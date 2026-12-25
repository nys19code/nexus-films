// Nexus Films : serveur local (Node, sans dépendance). Accessible seulement depuis ce PC.
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JsonStore, flushAll } from './lib/store.js';
import { Tmdb, slim } from './lib/tmdb.js';
import { Links, SERVICES, sortOffers, providerKey } from './lib/services.js';
import { Library, searchMatch } from './lib/library.js';
import { readExport, writeCsv, isRating } from './lib/letterboxd.js';
import { Taste } from './lib/gouts.js';
import { GENRES } from './lib/genres.js';
import { Trophies } from './lib/trophees.js';
import { Media } from './lib/media.js';
import { MAC, diskRoot } from './lib/systeme.js';
import { updates, PAGE } from './lib/maj.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const HOME = path.dirname(ROOT); // dossier de Nexus Films.exe
const DATA = process.env.NEXUS_DATA || path.join(HOME, 'data');
const IN_APP = process.argv.includes('--app'); // lancé par Nexus Films.exe
let port = Number(process.env.PORT) || 4810;

const config = new JsonStore(path.join(DATA, 'config.json'), {
  tmdbKey: '', language: 'fr-FR', region: 'BE',
  services: ['netflix', 'disney', 'prime', 'max', 'appletv'],
  folders: [], autoFolders: true, minSizeMb: 50,
});
const state = new JsonStore(path.join(DATA, 'state.json'), { list: [], seen: {}, likes: [], favorites: [], progress: {}, history: [], links: {}, films: {}, ratings: {}, profile: { name: '', photo: 0 } });

const clients = new Set();
const notify = (event, data) => { for (const c of clients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };

const tmdb = new Tmdb(config);
const links = new Links(path.join(DATA, 'links.json'), config, state);
const library = new Library(path.join(DATA, 'library.json'), config, tmdb, notify);
const media = new Media(path.join(DATA, 'cache'));
const maj = updates(ROOT, (x) => notify('maj', Math.round(x * 100) / 100));

/* ---------- petites aides ---------- */
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg' };
const CSP = fs.readFileSync(path.join(ROOT, 'lib/csp.txt'), 'utf8').trim(); // aussi lu par NexusFilms.cs

function json(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function body(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 200_000) throw new HttpError(413, 'Demande trop longue.'); }
  try { return JSON.parse(s || '{}'); } catch { throw new HttpError(400, 'Demande illisible.'); }
}
async function bytes(req, max) {
  const parts = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > max) throw new HttpError(413, 'Ce fichier est trop lourd.'); parts.push(c); }
  return Buffer.concat(parts);
}
const num = (v) => { const n = Number(v); if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Identifiant invalide.'); return n; };
function localFile(fid) {
  const f = library.get(fid);
  if (!f) throw new HttpError(404, "Ce fichier n'est plus dans ta bibliothèque.");
  if (!fs.existsSync(f.path)) throw new HttpError(410, 'Le disque de ce film n\'est pas branché, ou le fichier a été déplacé.');
  return f;
}
const PHOTO = path.join(DATA, 'profil.jpg'), BANNER = path.join(DATA, 'banniere.jpg');
const jpeg = async (req, max) => { const b = await bytes(req, max); if (b.length < 100 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) throw new HttpError(400, 'Cette image n\'est pas lisible.'); return b; };
/** Photos proposées : toutes les images du dossier assets/profils, dans l'ordre des noms. */
const avatars = async () => (await fsp.readdir(new URL('./public/assets/profils/', import.meta.url)).catch(() => [])).filter((f) => /^[\w-]+\.jpg$/.test(f)).sort();
/** Affiche et titre d'un film vu, gardés sur le disque pour afficher le profil sans attendre. */
async function filmCard(id) {
  const card = state.data.films[id];
  if (card?.date !== undefined) return card;
  try { const f = slim(await tmdb.get('/movie/' + id)); state.data.films[id] = { ...slimFilm(f), date: f.date }; state.save(); } catch (e) { if (!card) throw e; }
  return state.data.films[id];
}
/** Complète les dates de sortie manquantes, sans faire attendre l'affichage. */
const fillDates = () => Promise.all(Object.keys(state.data.seen).filter((id) => state.data.films[id]?.date === undefined).map((id) => filmCard(Number(id)).catch(() => {})));
/** Letterboxd utilise les titres anglais de TMDB : on cherche en anglais, en restant strict sur le titre. */
const letterboxdMatch = async ({ title, year }) => (await searchMatch(tmdb, { language: 'en-US', include_adult: 'false' }, title, year, 0.8))?.id || null;
/** Enregistre un fichier dans Téléchargements, sans jamais en remplacer un autre. */
async function toDownloads(name, ext, data) {
  const dir = process.env.NEXUS_TELECHARGEMENTS || (!MAC && await ps("(New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path").catch(() => '')) || path.join(os.homedir(), 'Downloads');
  for (let i = 1; ; i++) {
    const file = path.join(dir, `${name}${i > 1 ? ` (${i})` : ''}.${ext}`);
    try { await fsp.writeFile(file, data, { flag: 'wx' }); return file; } catch (e) { if (e.code !== 'EEXIST' || i > 500) throw new HttpError(500, 'Le fichier n\'a pas pu être enregistré dans Téléchargements.'); }
  }
}
function showFile(file) {
  if (!IN_APP) return;
  if (MAC) execFile('open', ['-R', file], () => {}); else spawn('explorer.exe', [`/select,"${file}"`], { windowsVerbatimArguments: true, stdio: 'ignore' }).on('error', () => {});
}
const slimFilm = (f) => ({ id: num(f?.id), title: String(f.title || '').slice(0, 300), year: String(f.year || '').slice(0, 4), poster: f.poster ? String(f.poster).slice(0, 100) : null, backdrop: f.backdrop ? String(f.backdrop).slice(0, 100) : null });
const ps = (script, env = {}) => new Promise((resolve, reject) => {
  execFile('powershell.exe', ['-NoProfile', '-STA', '-Command', script], { windowsHide: true, env: { ...process.env, ...env } }, (e, out) => (e ? reject(e) : resolve(out.trim())));
});

function publicFile([fid, f]) {
  const p = state.data.progress[fid];
  return { fid, film: f.film, title: f.title, year: f.year, name: path.basename(f.path), folder: path.dirname(f.path), size: f.size, online: f.online, episode: f.episode, manual: f.manual, addedAt: f.addedAt, progress: p ? { t: p.t, d: p.d, at: p.at } : null };
}
const localIds = () => { const m = new Map(); for (const [fid, f] of Object.entries(library.files)) if (f.film) { const o = m.get(f.film.id); if (!o || (!o.online && f.online)) m.set(f.film.id, { fid, online: f.online }); } return m; };

const trophies = new Trophies({ tmdb, store: new JsonStore(path.join(DATA, 'trophees.json'), { films: {}, sagas: {} }), region: () => config.data.region });
const taste = new Taste({ tmdb, store: new JsonStore(path.join(DATA, 'gouts.json'), { seeds: {}, pool: {}, last: null }), whereOf: (id) => whereOf(id) });
const forYou = () => taste.get({ seen: state.data.seen, ratings: state.data.ratings, list: state.data.list, likes: state.data.likes, favorites: state.data.favorites, services: config.data.services, region: config.data.region,
  disk: Object.values(library.files).filter((f) => f.online && f.film).map((f) => f.film.id).sort() });
async function whereOf(id, region) {
  const w = sortOffers(region === undefined ? await tmdb.providers(id) : region, config.data.services);
  // On vérifie que le fichier est là maintenant : supprimé ou débranché, on ne propose pas de le lire.
  const files = library.forFilm(id).filter((f) => f.online === false || fs.existsSync(f.path) || !fs.existsSync(diskRoot(f.path)))
    .map((f) => publicFile([f.fid, { ...f, online: f.online && fs.existsSync(f.path) }])).sort((a, b) => b.online - a.online || b.size - a.size);
  return { ...w, files };
}

/** Identifiants TMDB des plateformes choisies, pour les listes « disponible sur ». */
async function providerIds(keys) {
  const all = await regionProviders();
  return all.filter((p) => keys.includes(p.key)).flatMap((p) => p.ids);
}
async function regionProviders() {
  const region = config.data.region;
  const r = await tmdb.get('/watch/providers/movie', { watch_region: region }, 24 * 3600_000);
  const map = new Map();
  for (const p of (r.results || []).sort((a, b) => (a.display_priorities?.[region] ?? 999) - (b.display_priorities?.[region] ?? 999))) {
    if (p.provider_id === 10 || p.provider_id === 2) continue; // boutiques à l'acte
    const key = providerKey(p);
    const s = SERVICES.find((x) => x.key === key);
    if (map.has(key)) map.get(key).ids.push(p.provider_id);
    else map.set(key, { key, name: s?.name || p.provider_name, logo: p.logo_path, ids: [p.provider_id] });
  }
  return [...map.values()];
}
const today = (offset = 0) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10);

/** service=netflix,disney : films présents sur au moins une des plateformes cochées ; « tout » : tout le catalogue ; rien : mes applis. */
function asked(url) {
  const service = url.searchParams.get('service') || '', picked = service.split(',').filter(Boolean).slice(0, 30);
  return service === 'tout' ? [] : picked.length ? picked : config.data.services;
}
/** Une ligne par catégorie : les films du moment, sans répéter le même film d'une ligne à l'autre. */
async function categories(services) {
  const pools = await Promise.all(GENRES.map(async ({ id }) => {
    const now = (await discover({ services, genre: id, recent: true, q: { 'vote_count.gte': 20 } })).films;
    if (now.length >= 12) return now;
    const known = (await discover({ services, genre: id, q: { 'vote_count.gte': 150 } })).films; // genre peu fourni en ce moment : on complète avec les plus populaires
    return [...now, ...known.filter((f) => !now.some((x) => x.id === f.id))];
  }));
  const used = new Set();
  return { rows: GENRES.map((g, i) => {
    const order = pools[i].filter((f) => f.poster && /\p{Script=Latin}/u.test(f.title)).map((f, n) => ({ f, n: n + (f.main === g.id ? 0 : 4) })).sort((a, b) => a.n - b.n).map((x) => x.f); // d'abord les films dont c'est le genre principal
    const films = [...order.filter((f) => !used.has(f.id)), ...order.filter((f) => used.has(f.id))].slice(0, 5);
    for (const f of films) used.add(f.id);
    return { ...g, films };
  }) };
}
async function discover({ services, genre, sort, page, recent, q }) {
  const ids = await providerIds(services);
  if (services.length && !ids.length) return { films: [], page: 1, pages: 1 };
  const params = { sort_by: sort || 'popularity.desc', page: page || 1, watch_region: config.data.region, 'primary_release_date.lte': today(), ...q };
  if (ids.length) { params.with_watch_providers = ids.join('|'); params.with_watch_monetization_types = 'flatrate|free|ads'; }
  if (genre) params.with_genres = genre;
  if (sort === 'vote_average.desc') params['vote_count.gte'] = 400;
  if (sort === 'primary_release_date.desc') params['vote_count.gte'] = 20;
  if (recent) params['primary_release_date.gte'] = today(-450);
  return tmdb.list('/discover/movie', params);
}

/* ---------- API ---------- */
const api = {
  'GET ouverture': async () => ({ mode: config.data.ouverture || 'son' }), // l'animation du lancement : son, muet ou non
  // ---------- mises à jour ----------
  'GET maj': async () => maj.check(),
  'POST maj': async () => maj.install(),
  'POST maj-annuler': async () => maj.cancel(),
  'POST maj-relancer': async () => { flushAll(); return maj.restart(); },

  'GET config': async () => {
    const folders = await library.folders();
    return {
      welcome: !config.data.welcomed && !state.data.profile.name && !Object.keys(state.data.seen).length, // premier lancement chez quelqu'un
      country: new Intl.Locale(Intl.DateTimeFormat().resolvedOptions().locale).region || '', // pays réglé dans Windows
      system: MAC ? 'mac' : 'windows',
      catalogue: !!tmdb.key, region: config.data.region, services: config.data.services, autoFolders: config.data.autoFolders, ouverture: config.data.ouverture || 'son',
      folders: folders.map((f) => ({ ...f, count: Object.values(library.files).filter((x) => x.path.toLowerCase().startsWith((f.real || f.path).toLowerCase())).length })),
      known: SERVICES.map(({ key, name, color, fg, bg }) => ({ key, name, color, fg, bg, logo: `/assets/logos/${key}.svg` })),
      ffmpeg: (await media.ready, media.ffmpeg), scanning: !!library.scanning,
    };
  },
  'POST config': async (_, req) => {
    const b = await body(req);
    if (Array.isArray(b.services)) config.data.services = [...new Set(b.services.filter((k) => /^(\w{2,12}|p\d+)$/.test(k)))];
    if (typeof b.region === 'string' && /^[A-Z]{2}$/.test(b.region)) config.data.region = b.region;
    if (b.welcomed) config.data.welcomed = true;
    if (['son', 'muet', 'non'].includes(b.ouverture)) config.data.ouverture = b.ouverture;
    if (typeof b.autoFolders === 'boolean') config.data.autoFolders = b.autoFolders;
    if (typeof b.tmdbKey === 'string') {
      const k = b.tmdbKey.trim();
      if (!/^[0-9a-f]{32}$|^eyJ[\w.-]{60,}$/.test(k)) throw new HttpError(400, 'Cette clé n\'a pas le bon format. Copie-la en entier : elle fait 32 caractères, ou commence par « eyJ ».');
      const old = config.data.tmdbKey;
      config.data.tmdbKey = k; tmdb.clear();
      try { await tmdb.get('/configuration'); } catch (e) { config.data.tmdbKey = old; throw e.code === 'auth' ? new HttpError(400, 'TMDB refuse cette clé. Vérifie que tu l\'as copiée en entier.') : e; }
    }
    let rescan = b.autoFolders !== undefined || b.tmdbKey !== undefined;
    if (typeof b.addFolder === 'string') {
      const p = path.normalize(b.addFolder.trim());
      if (!path.isAbsolute(p) || !(await fsp.stat(p).catch(() => null))?.isDirectory()) throw new HttpError(400, "Ce dossier n'existe pas.");
      if (!config.data.folders.some((f) => f.toLowerCase() === p.toLowerCase())) config.data.folders.push(p);
      rescan = true;
    }
    if (typeof b.removeFolder === 'string') { config.data.folders = config.data.folders.filter((f) => f !== b.removeFolder); rescan = true; }
    config.flush();
    if (rescan) { library.retryUnmatched(); (library.scanning || Promise.resolve()).then(() => library.scan()); }
    return api['GET config']();
  },
  'GET providers': async () => ({ providers: await regionProviders() }),
  'GET genres': async () => ({ genres: GENRES }),
  'GET categories': async (url) => categories(asked(url)),

  'GET home': async () => {
    const { services } = config.data;
    const known = await regionProviders();
    const safe = (p) => p.catch(() => ({ films: [] }));
    const shown = services.map((k) => known.find((p) => p.key === k)).filter(Boolean).slice(0, 8);
    const [trend, fresh, ...perService] = await Promise.all([
      tmdb.list('/trending/movie/week', {}),
      services.length ? safe(discover({ services, recent: true })) : { films: [] },
      ...shown.map((s) => safe(discover({ services: [s.key] }))),
    ]);
    // À la une : seulement des films regardables tout de suite.
    const pool = [...trend.films, ...fresh.films].filter((f, i, a) => f.backdrop && f.overview && a.findIndex((x) => x.id === f.id) === i).slice(0, 26);
    const wheres = await Promise.all(pool.map((f) => whereOf(f.id).catch(() => null)));
    const hero = pool.map((f, i) => ({ ...f, where: wheres[i] })).filter((f) => f.where && (f.where.mine.length || f.where.files.some((x) => x.online))).slice(0, 8);
    return { hero, trending: trend.films, fresh: fresh.films, services: shown.map((s, i) => ({ key: s.key, name: s.name, logo: s.logo, films: perService[i].films })) };
  },
  'GET search': async (url) => {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 120);
    if (!q) return { films: [], files: [], page: 1, pages: 1 };
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    // Fichiers sans fiche dans le catalogue : on les trouve quand même par leur nom.
    const files = page > 1 ? [] : Object.entries(library.files).filter(([, f]) => !f.film && flat(`${f.title} ${path.basename(f.path)}`).includes(flat(q))).map(publicFile);
    let r;
    try { r = await tmdb.list('/search/movie', { query: q, page, region: config.data.region }); } catch (e) {
      // Sans internet, on cherche dans les films du disque.
      const mine = [...new Map(Object.values(library.files).filter((f) => f.film && flat(f.film.title).includes(flat(q))).map((f) => [f.film.id, f.film])).values()];
      if (!mine.length && !files.length) throw e;
      return { films: mine, files, page: 1, pages: 1, offline: true };
    }
    return { ...r, files };
  },
  'GET pour-vous': async () => forYou(),
  'GET where': async (url) => {
    const ids = (url.searchParams.get('ids') || '').split(',').filter(Boolean).slice(0, 40).map(num);
    const out = {};
    await Promise.all(ids.map(async (id) => { try { out[id] = await whereOf(id); } catch { /* badge absent */ } }));
    return out;
  },
  'GET discover': async (url) => {
    const g = url.searchParams;
    const sort = ['popularity.desc', 'vote_average.desc', 'primary_release_date.desc'].includes(g.get('sort')) ? g.get('sort') : 'popularity.desc';
    return discover({ services: asked(url), genre: Number(g.get('genre')) || undefined, sort, page: Math.min(500, Math.max(1, Number(g.get('page')) || 1)) });
  },
  'GET library': async () => ({ files: Object.entries(library.files).map(publicFile), scanning: !!library.scanning }),
  'POST scan': async (_, req) => {
    const { quiet } = await body(req);
    if (!quiet) library.retryUnmatched();
    if (!quiet || Date.now() - library.lastScan > 60_000) library.scan();
    return { ok: true };
  },
  'POST match': async (_, req) => { const b = await body(req); await library.setMatch(String(b.fid), b.filmId ? num(b.filmId) : null); return { ok: true }; },
  'POST flux-stop': async (_, req) => { media.close(String((await body(req)).sid || '')); return { ok: true }; },
  'POST open-file': async (_, req) => {
    const f = localFile(String((await body(req)).fid));
    spawn(MAC ? 'open' : 'explorer.exe', [f.path], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true };
  },
  // Mac seulement : la fenêtre n'ouvre ni les autres applis ni les sélecteurs de fichiers, le serveur s'en charge.
  'POST open-url': async (_, req) => {
    const href = String((await body(req)).href || '');
    const to = /^\/ouvrir\/\d+\/[a-z]+$/.test(href) ? `http://127.0.0.1:${port}${href}` : /^https:\/\/(www\.)?(youtube|themoviedb|letterboxd)\.(com|org)\//.test(href) || href === PAGE ? href : null;
    if (!MAC || !to) throw new HttpError(400, "Je ne peux pas ouvrir ce lien.");
    spawn('open', [to], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true };
  },
  'POST choose': async (_, req) => {
    if (!MAC) throw new HttpError(400, 'Réservé à la version Mac.');
    const what = { folder: 'choose folder with prompt "Choisis le dossier qui contient tes films"', image: 'choose file with prompt "Choisis une image" of type {"public.image"}', letterboxd: 'choose file with prompt "Choisis ton export Letterboxd" of type {"zip", "csv"}' }[(await body(req)).kind];
    if (!what) throw new HttpError(400, 'Demande illisible.');
    const file = await new Promise((ok) => { execFile('osascript', ['-e', 'activate', '-e', `POSIX path of (${what})`], (e, out) => ok(e ? '' : out.replace(/\r?\n$/, ''))); }); // annulé : vide
    if (!file || what.startsWith('choose folder')) return { path: file };
    if ((await fsp.stat(file)).size > 60 * 1048576) throw new HttpError(400, 'Ce fichier est trop lourd.');
    return { path: file, name: path.basename(file), data: (await fsp.readFile(file)).toString('base64') };
  },
  'POST shortcut': async (_, req) => { // « menu » = menu Démarrer de Windows, sinon le Bureau
    const menu = (await body(req)).where === 'menu';
    await ps(`$d=[Environment]::GetFolderPath($env:NF_WHERE); $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'Nexus.lnk'));
      $s.TargetPath=$env:NF_EXE; $s.WorkingDirectory=$env:NF_DIR; $s.IconLocation=$env:NF_EXE+',0'; $s.Description='Nexus Films'; $s.Save()`,
    { NF_EXE: path.join(HOME, 'Nexus Films.exe'), NF_DIR: HOME, NF_WHERE: menu ? 'Programs' : 'Desktop' });
    return { ok: true };
  },

  'GET state': async () => ({ list: state.data.list, seen: state.data.seen, likes: state.data.likes, favorites: state.data.favorites, ratings: state.data.ratings, history: state.data.history, profile: state.data.profile, avatars: await avatars() }),

  // ---------- trophées ----------
  // annoncer=1 : l'interface va montrer les nouveaux trophées, on ne les signalera plus.
  'GET trophees': async (url) => {
    const kept = state.data.trophies ||= {};
    const { trophies: list, complete } = await trophies.get(state.data.seen, state.data.ratings || {}, kept);
    const told = state.data.told, won = list.filter((t) => t.at !== null).map((t) => t.id);
    if (url.searchParams.get('annoncer') && complete) state.data.told = won;
    if (complete && state.data.profile.trophies?.some((id) => !won.includes(id))) state.data.profile = { ...state.data.profile, trophies: state.data.profile.trophies.filter((id) => won.includes(id)) };
    state.save();
    return { trophies: list, fresh: won.filter((id) => !told?.includes(id)), first: !told, profile: state.data.profile };
  },

  // ---------- profil ----------
  'GET vus': async () => {
    const ids = Object.keys(state.data.seen).map(Number);
    await Promise.all(ids.filter((id) => !state.data.films[id]).map((id) => filmCard(id).catch(() => {})));
    fillDates();
    const films = ids.map((id) => ({ ...(state.data.films[id] || { id, title: 'Film indisponible', year: '', poster: null }), at: state.data.seen[id] }));
    return { films: films.sort((a, b) => b.at - a.at) };
  },
  'POST profile': async (_, req) => {
    const b = await body(req);
    if (typeof b.name === 'string') state.data.profile = { ...state.data.profile, name: b.name.trim().replace(/\s+/g, ' ').slice(0, 40) };
    if (typeof b.avatar === 'string') { // une photo proposée ne remplace pas la mienne : elle passe seulement devant
      if (b.avatar && !(await avatars()).includes(b.avatar)) throw new HttpError(400, 'Cette photo n\'existe plus.');
      state.data.profile = { ...state.data.profile, avatar: b.avatar };
    }
    if (b.photo === false) { state.data.profile = { ...state.data.profile, photo: 0 }; await fsp.rm(PHOTO, { force: true }); }
    // bannière : '' (aucune), 'perso:<date>' (mon image) ou '/image.jpg' (image d'un film)
    if (typeof b.banner === 'string') {
      if (b.banner && !/^\/[\w-]+\.(jpg|png)$/.test(b.banner)) throw new HttpError(400, 'Cette image n\'est pas valable.');
      state.data.profile = { ...state.data.profile, banner: b.banner, bannerY: 30 };
      await fsp.rm(BANNER, { force: true });
    }
    if (Number.isFinite(b.bannerY)) state.data.profile = { ...state.data.profile, bannerY: Math.min(100, Math.max(0, Math.round(b.bannerY))) };
    if (typeof b.tag === 'string') state.data.profile = { ...state.data.profile, tag: b.tag.trim().replace(/\s+/g, ' ').slice(0, 24) };
    if (Array.isArray(b.trophies)) state.data.profile = { ...state.data.profile, trophies: [...new Set(b.trophies)].filter((id) => state.data.trophies?.[id]).slice(0, 3) }; // vitrine : trois trophées gagnés au plus
    if (/^[a-z]{3,10}$/.test(b.tagColor)) state.data.profile = { ...state.data.profile, tagColor: b.tagColor };
    state.save();
    return { profile: state.data.profile };
  },
  /** Enregistre la carte de visite dans Téléchargements, sans remplacer une ancienne, et montre le fichier. */
  'POST carte': async (_, req) => {
    const png = await bytes(req, 20_000_000);
    if (png.length < 100 || png.readUInt32BE(0) !== 0x89504e47) throw new HttpError(400, 'Cette image n\'est pas lisible.');
    const file = await toDownloads(`Carte Nexus ${state.data.profile.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim()}`.trim(), 'png', png);
    showFile(file);
    return { name: path.basename(file) };
  },
  'POST photo': async (_, req) => { // l'interface envoie toujours un petit JPEG carré
    await fsp.writeFile(PHOTO, await jpeg(req, 3_000_000));
    state.data.profile = { ...state.data.profile, photo: Date.now(), avatar: '' };
    state.save();
    return { profile: state.data.profile };
  },
  'POST banner': async (_, req) => {
    await fsp.writeFile(BANNER, await jpeg(req, 8_000_000));
    state.data.profile = { ...state.data.profile, banner: 'perso:' + Date.now(), bannerY: 50 };
    state.save();
    return { profile: state.data.profile };
  },
  'POST letterboxd': async (url, req) => {
    let found;
    try { found = readExport(await bytes(req, 60_000_000), url.searchParams.get('nom') || ''); } catch (e) {
      if (e instanceof HttpError) throw e;
      throw new HttpError(400, 'Ce fichier n\'est pas un export Letterboxd. Choisis le .zip reçu de Letterboxd, ou un des fichiers ratings.csv et watchlist.csv qu\'il contient.');
    }
    const all = url.searchParams.get('tout') === '1';
    const missing = [], wished = [];
    let added = 0, already = 0, dated = 0, noted = 0, renoted = 0, offline = null;
    const each = (films, act) => Promise.all(films.map(async (f) => {
      try {
        const id = await letterboxdMatch(f);
        if (id) act(id, f, await filmCard(id)); else missing.push({ title: f.title, year: f.year });
      } catch (e) { offline = e; }
    }));
    await each(all ? [...found.rated, ...found.others] : found.rated, (id, f) => {
      const old = state.data.seen[id];
      if (!old) { state.data.seen[id] = f.date || Date.now(); added++; } else {
        already++; // la date du journal est la bonne ; sinon on garde la plus ancienne des deux
        if (f.date && f.date !== old && (f.watched || f.date < old)) { state.data.seen[id] = f.date; dated++; }
      }
      if (f.rating) { noted++; if (state.data.ratings[id] !== f.rating) renoted++; state.data.ratings[id] = f.rating; } // la note de Letterboxd remplace celle d'ici
    });
    // La watchlist va dans Ma liste, sans les films déjà vus ni ceux qui y sont déjà.
    await each(found.wish, (id, f, card) => { wished.push({ ...card, at: f.date || Date.now() }); });
    const inList = new Set(state.data.list.map((f) => f.id)), before = state.data.list.length;
    const fresh = wished.filter((f) => !state.data.seen[f.id] && !inList.has(f.id) && inList.add(f.id)).sort((x, y) => y.at - x.at);
    state.data.list = [...state.data.list, ...fresh];
    state.save();
    if (offline) throw offline;
    return { added, already, dated, noted, renoted, ratings: state.data.ratings, listed: state.data.list.length - before, wish: found.wish.length, wishSeen: wished.filter((f) => state.data.seen[f.id]).length, missing: missing.sort((x, y) => x.title.localeCompare(y.title)), others: all ? 0 : found.others.length, seen: state.data.seen, list: state.data.list };
  },

  /** L'inverse : un fichier avec les films vus et leurs notes, un autre avec Ma liste, à déposer sur Letterboxd. */
  'POST letterboxd-export': async (_, req) => {
    const { dates } = await body(req), { seen, ratings, films, list } = state.data;
    const ids = Object.keys(seen).map(Number).sort((a, b) => seen[b] - seen[a]), done = {};
    if (!ids.length && !list.length) throw new HttpError(400, 'Il n\'y a encore aucun film à exporter.');
    if (list.length) done.list = await toDownloads('Nexus vers Letterboxd - ma liste', 'csv', writeCsv(list));
    if (ids.length) done.seen = await toDownloads('Nexus vers Letterboxd - films vus', 'csv', writeCsv(ids.map((id) => ({ ...films[id], id, at: seen[id] })), { ratings, dates: dates === true }));
    showFile(done.seen || done.list);
    return { seen: done.seen && path.basename(done.seen), list: done.list && path.basename(done.list), films: ids.length, notes: ids.filter((id) => ratings[id]).length, listed: list.length };
  },

  'POST list': async (_, req) => {
    const { film, on } = await body(req);
    const f = slimFilm(film);
    state.data.list = state.data.list.filter((x) => x.id !== f.id);
    if (on) state.data.list.unshift({ ...f, at: Date.now() });
    state.save();
    return { list: state.data.list };
  },
  'POST likes': async (_, req) => {
    const { film, on } = await body(req);
    const f = slimFilm(film);
    state.data.likes = state.data.likes.filter((x) => x.id !== f.id);
    if (on) { state.data.likes.unshift({ ...f, at: Date.now() }); state.data.seen[f.id] ||= Date.now(); } // aimé, donc déjà vu
    state.save();
    return { likes: state.data.likes, seen: state.data.seen };
  },
  'POST favorites': async (_, req) => { // cinq films au plus, dans l'ordre où on les a choisis
    const { film, on } = await body(req);
    const f = slimFilm(film), others = state.data.favorites.filter((x) => x.id !== f.id);
    if (on && others.length >= 5) throw new HttpError(409, 'Tu as déjà 5 favoris. Retires-en un d\'abord.');
    if (!on) state.data.favorites = others; else if (others.length === state.data.favorites.length) state.data.favorites = [...others, { ...f, at: Date.now() }];
    if (on) state.data.seen[f.id] ||= Date.now();
    state.save();
    return { favorites: state.data.favorites, seen: state.data.seen };
  },
  'POST seen': async (_, req) => {
    const { id, on } = await body(req);
    if (on) state.data.seen[num(id)] = Date.now(); else delete state.data.seen[num(id)];
    state.save();
    return { seen: state.data.seen };
  },
  'POST rating': async (_, req) => { // de 0,5 à 5 par demi-étoile ; 0 enlève la note
    const { film, value } = await body(req), f = slimFilm(film);
    if (value !== 0 && !isRating(value)) throw new HttpError(400, 'Cette note n\'est pas valable.');
    if (value) { state.data.ratings[f.id] = value; state.data.seen[f.id] ||= Date.now(); } else delete state.data.ratings[f.id]; // noté, donc déjà vu
    state.save();
    return { ratings: state.data.ratings, seen: state.data.seen };
  },
  'POST history': async (_, req) => {
    const { film, key, name } = await body(req);
    const f = slimFilm(film);
    state.data.history = [{ ...f, key: String(key).slice(0, 20), name: String(name || '').slice(0, 60), at: Date.now() }, ...state.data.history.filter((h) => h.id !== f.id)].slice(0, 30);
    state.save();
    return { history: state.data.history };
  },
  'POST history-remove': async (_, req) => { const id = num((await body(req)).id); state.data.history = state.data.history.filter((h) => h.id !== id); state.save(); return { history: state.data.history }; },
  'POST progress': async (_, req) => {
    const { fid, t, d } = await body(req);
    const f = library.get(String(fid));
    if (!f || !(t >= 0) || !(d > 0)) throw new HttpError(400, 'Progression invalide.');
    if (t / d > 0.94) { delete state.data.progress[fid]; if (f.film) state.data.seen[f.film.id] = Date.now(); } else if (t > 30) state.data.progress[fid] = { t, d, at: Date.now() }; else delete state.data.progress[fid];
    state.save();
    return { ok: true };
  },
  'POST progress-remove': async (_, req) => { delete state.data.progress[String((await body(req)).fid)]; state.save(); return { ok: true }; },
};

/* Routes avec identifiant : /api/<nom>/<id>/<suite> */
const apiId = {
  'GET film': async ([id]) => {
    const film = await tmdb.film(num(id));
    const { providers, ...rest } = film;
    const local = localIds();
    return { ...rest, similar: rest.similar.map((s) => ({ ...s, local: local.has(s.id) })), where: await whereOf(film.id, providers) };
  },
  // Dit pour chaque appli si le lien mène droit au film ou seulement à une recherche.
  'GET links': async ([id], url) => {
    const title = (await tmdb.film(num(id))).title;
    const out = {};
    for (const k of (url.searchParams.get('keys') || '').split(',').filter(Boolean).slice(0, 30)) { const l = await links.resolve(num(id), title, k, ''); out[k] = { exact: l.exact, mode: l.mode, saved: l.saved }; }
    return out;
  },
  'POST links': async ([id, key], url, req) => { try { links.saveManual(num(id), key, (await body(req)).url); } catch (e) { throw new HttpError(400, e.message); } return { ok: true }; },
  'GET media': async ([fid], url) => {
    const f = localFile(fid);
    await media.ready;
    if (!media.ffmpeg) return { mode: 'direct', duration: 0, audio: [], subs: [], resume: state.data.progress[fid]?.t || 0, file: publicFile([fid, f]) };
    const info = await media.probe(fid, f.path).catch(() => { throw new HttpError(422, 'Ce fichier est illisible ou abîmé.'); });
    const audio = Math.min(Number(url.searchParams.get('audio')) || 0, Math.max(0, info.audio.length - 1));
    return {
      ...media.plan(info, f.path, caps(url), audio), duration: info.duration, video: info.video, audio: info.audio, resume: state.data.progress[fid]?.t || 0,
      subs: info.subs.map(({ id, label, forced }) => ({ id, label, forced })), file: publicFile([fid, f]),
    };
  },
  'GET start': async ([fid], url) => {
    const f = localFile(fid);
    const info = await media.probe(fid, f.path);
    return { t: await media.startPoint(info, f.path, Number(url.searchParams.get('t')) || 0, url.searchParams.get('mode')) };
  },
  'GET subs': async ([fid, id]) => { const f = localFile(fid); return { cues: await media.subtitles(fid, await media.probe(fid, f.path), f.path, id) }; },
};
const caps = (url) => Object.fromEntries(['hevc', 'av1', 'vp9', 'apple'].map((k) => [k, url.searchParams.get(k) === '1']));

/* ---------- HTTP ---------- */
async function handle(req, res) {
  // Refuse les pages web extérieures qui tenteraient de parler au hub.
  if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return void res.writeHead(403).end();
  const url = new URL(req.url, `http://localhost:${port}/`);
  const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);

  if (parts[0] === 'api') {
    if (req.method !== 'GET' && req.headers['x-nexus'] !== '1') throw new HttpError(403, 'Demande refusée.');
    if (parts[1] === 'events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      clients.add(res);
      res.on('close', () => { clients.delete(res); });
      return;
    }
    const name = `${req.method} ${parts[1]}`;
    if (parts.length === 2 && Object.hasOwn(api, name)) {
      const out = await api[name](url, req);
      return json(res, out);
    }
    if (parts.length > 2 && Object.hasOwn(apiId, name)) return json(res, await apiId[name](parts.slice(2), url, req));
    throw new HttpError(404, 'Page inconnue.');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Méthode refusée.');

  if (url.pathname === '/profil/photo.jpg' || url.pathname === '/profil/banniere.jpg') {
    const b = await fsp.readFile(url.pathname.includes('photo') ? PHOTO : BANNER).catch(() => { throw new HttpError(404, 'Pas d\'image.'); });
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': b.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    return res.end(b);
  }
  if (parts[0] === 'ouvrir' && parts.length === 3) { // /ouvrir/<film>/<appli> : redirige vers la plateforme
    const film = await tmdb.film(num(parts[1]));
    const p = [...(film.providers?.flatrate || []), ...(film.providers?.free || []), ...(film.providers?.ads || []), ...(film.providers?.rent || []), ...(film.providers?.buy || [])].find((x) => providerKey(x) === parts[2]);
    const { url: to } = await links.resolve(film.id, film.title, parts[2], p?.provider_name || '');
    return void res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }).end();
  }
  if (parts[0] === 'video') return media.serveFile(req, res, localFile(parts[1]).path);
  if (parts[0] === 'flux' || parts[0] === 'morceau') {
    const f = localFile(parts[1]);
    const info = await media.probe(parts[1], f.path);
    const audio = Math.min(Math.max(0, Number(url.searchParams.get('audio')) || 0), Math.max(0, info.audio.length - 1));
    const options = { t: Math.max(0, Number(url.searchParams.get('t')) || 0), audio, mode: url.searchParams.get('mode') === 'copy' ? 'copy' : 'convert' };
    if (parts[0] === 'flux') return media.convert(res, info, f.path, options);
    const sid = url.searchParams.get('sid') || '';
    if (!/^[\w-]{8,64}$/.test(sid)) throw new HttpError(400, 'Demande incomplète.');
    const piece = await media.piece(sid, Number(url.searchParams.get('n')) || 0, info, f.path, options).catch((e) => { throw new HttpError(422, e.message); });
    if (!piece) throw new HttpError(410, 'La lecture a été interrompue.');
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': piece.data.length, 'Cache-Control': 'no-store', 'X-Fin': piece.last ? '1' : '0' });
    return res.end(piece.data);
  }
  if (parts[0] === 'vignette') {
    const out = await media.thumb(parts[1], localFile(parts[1]).path).catch(() => null);
    if (!out) throw new HttpError(404, 'Pas de vignette.');
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=86400' });
    return void fs.createReadStream(out).pipe(res);
  }

  const file = path.join(PUBLIC, parts.length ? path.join(...parts) : 'index.html');
  if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(403, 'Accès refusé.');
  const data = await fsp.readFile(file).catch(() => { throw new HttpError(404, 'Page inconnue.'); });
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache',
    'Content-Security-Policy': CSP, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  res.end(data);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (res.headersSent) return res.destroy();
    const status = e.status || { nokey: 428, auth: 401, notfound: 404, network: 502, http: 502 }[e.code] || 500;
    if (status === 500) console.error(e);
    json(res, { error: status === 500 ? 'Quelque chose a coincé. Réessaie.' : e.message, code: e.code || null }, status);
  });
});

function stop() { media.stopAll(); flushAll(); process.exit(0); }

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && IN_APP && port) { port = 0; server.listen(0, '127.0.0.1'); return; } // port pris : on en prend un libre
  console.error(e.code === 'EADDRINUSE' ? `Le port ${port} est déjà utilisé.` : e);
  process.exit(1);
});
server.on('listening', () => {
  port = server.address().port;
  console.log(IN_APP ? `PRET ${port}` : `Nexus Films : http://localhost:${port}/`);
  library.scan();
  if (IN_APP) setTimeout(() => { fillDates(); Promise.resolve(forYou()).catch(() => {}).then(() => trophies.get(state.data.seen, state.data.ratings || {}, state.data.trophies ||= {})).catch(() => {}); }, 4000).unref(); // « Pour vous » prêt avant qu'on l'ouvre
});
server.listen(port, '127.0.0.1');
setInterval(() => { for (const c of clients) c.write(': ping\n\n'); }, 25_000).unref();
// La fenêtre est fermée : on s'arrête aussi, pour ne rien laisser tourner en arrière-plan.
if (IN_APP) {
  process.stdin.on('end', stop).on('error', stop).resume();
  const parent = process.ppid;
  const orphan = () => { try { process.kill(parent, 0); return process.ppid !== parent; } catch (e) { return e.code !== 'EPERM'; } };
  let opened = false, empty = 0;
  setInterval(() => {
    if (orphan()) return stop(); // la fenêtre a planté ou a été tuée
    if (!MAC) return;
    // Mac : plus aucune page ouverte depuis 20 secondes (utile aussi quand Nexus s'est ouvert dans le navigateur).
    opened ||= clients.size > 0;
    empty = opened && !clients.size ? empty + 1 : 0;
    if (empty >= 10) { try { process.kill(parent); } catch { /* déjà fermée */ } stop(); }
  }, 2000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
