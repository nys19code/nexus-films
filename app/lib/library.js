// Films du disque : dossiers suivis, lecture des noms de fichiers, association avec le catalogue.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MAC, diskRoot } from './systeme.js';
import crypto from 'node:crypto';
import { JsonStore } from './store.js';

const VIDEO = new Set(['.mkv', '.mp4', '.m4v', '.avi', '.mov', '.webm', '.wmv', '.ts', '.m2ts', '.mpg', '.mpeg', '.flv', '.divx']);
const SKIP_DIR = /^(\$.*|system volume information|windows|program files.*|programdata|windowsapps|steamlibrary|node_modules|appdata|\..*|sample|samples|extras|featurettes|bonus|trailers?)$/i;
const SKIP_FILE = /(^|[ ._-])(sample|trailer|bande[ ._-]annonce)([ ._-]|$)/i;
const AUTO_NAMES = ['Films', 'Film', 'Movies'];
const STRONG = /\b(2160p|1080[pi]|720p|576p|480p|4k|uhd|blu ?-?ray|bdrip|brrip|bdremux|remux|dvdrip|dvdscr|web ?-?dl|web ?-?rip|hdtv|hdrip|hdlight|hdcam|[xh] ?26[45]|hevc|xvid|divx|10 ?bits?|hdr10?|dts|e?ac3|ddp?[ .]?5|aac|truefrench|vff|vfq|vfi|vf2|vostfr|subfrench)\b/i;
const WEAK_END = /[\s-]+(french|english|multi|vf|vo|vost|web|dvd|extended|unrated|proper|repack|imax|remastered|custom|internal|limited|version longue|director'?s cut)$/i;

const strip = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();

/** « Le.Film.2019.MULTi.1080p.mkv » → { title: 'Le Film', year: 2019 } */
export function parseName(raw) {
  let s = raw.replace(/\[[^\]]*\]/g, ' ').replace(/^www\.\S+\s*-\s*/i, '');
  if (!/\s/.test(s.trim()) || (s.match(/[._]/g) || []).length > 2) s = s.replace(/[._]+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  const episode = /\bS\d{1,2} ?E\d{1,3}\b|\b\d{1,2}x\d{2}\b/i.test(s);
  const strong = STRONG.exec(s);
  const head = strong && strong.index > 0 ? s.slice(0, strong.index) : s;
  const max = new Date().getFullYear() + 1;
  const years = [...head.matchAll(/(?<=[\s(.])((?:19|20)\d{2})(?=$|[\s).,-])/g)].filter((m) => Number(m[1]) <= max && m.index > 1);
  const y = years.at(-1);
  let title = y ? head.slice(0, y.index) : head;
  title = title.replace(/[(){}]/g, ' ').replace(/\s+/g, ' ').replace(/[\s\-–.,]+$/, '').trim();
  while (WEAK_END.test(title) && (strong || y || !/[\s]web$/i.test(title))) title = title.replace(WEAK_END, '').trim();
  return { title: title || s, year: y ? Number(y[1]) : null, episode };
}

function similarity(a, b) {
  a = strip(a).replace(/ /g, ''); b = strip(b).replace(/ /g, '');
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const A = grams(a), B = grams(b);
  let common = 0;
  for (const [g, n] of A) common += Math.min(n, B.get(g) || 0);
  return (2 * common) / (a.length + b.length - 2 || 1);
}

/** Meilleur résultat, ou null si rien n'est assez ressemblant : mieux vaut demander que se tromper. */
export function pickMatch(results, title, year, min = 0.55) {
  let best = null;
  results.slice(0, 10).forEach((r, rank) => {
    const sim = Math.max(similarity(title, r.title || ''), similarity(title, r.original_title || ''));
    const ry = Number((r.release_date || '').slice(0, 4)) || null;
    const gap = year && ry ? Math.abs(year - ry) : null;
    const ok = year ? gap !== null && gap <= 1 && sim >= min : sim >= 0.85;
    const score = sim + (gap === 0 ? 0.3 : 0) + Math.min(r.popularity || 0, 50) / 500 - rank * 0.01;
    if (ok && (!best || score > best.score)) best = { r, score };
  });
  if (!best && year && results.length && results.length <= 3) {
    // Titre local très différent (titre belge, québécois…) mais recherche sans ambiguïté.
    const r = results[0];
    if (Number((r.release_date || '').slice(0, 4)) === year) return r;
  }
  return best?.r || null;
}

const KNOWN = 50; // votes sur TMDB
/**
 * Cherche d'abord l'année demandée. Si le film trouvé est presque inconnu, un film connu du même titre à un an près passe devant :
 * l'année est souvent celle d'un festival, et TMDB retient celle de la sortie en salles.
 */
export async function searchMatch(tmdb, params, title, year, min) {
  const search = async (more) => (await tmdb.get('/search/movie', { ...params, query: title, ...more })).results || [];
  const hit = year ? pickMatch(await search({ year }), title, year, min) : null;
  if (hit && hit.vote_count >= KNOWN) return hit;
  const wide = await search();
  if (!hit) return pickMatch(wide, title, year, min);
  const like = (r) => Math.max(similarity(title, r.title || ''), similarity(title, r.original_title || ''));
  const near = (r) => Math.abs(year - Number((r.release_date || '').slice(0, 4))) <= 1;
  const known = wide.filter((r) => r.vote_count >= KNOWN && r.vote_count > 20 * (hit.vote_count || 0) && near(r) && like(r) >= Math.max(like(hit), 0.9));
  return known.sort((a, b) => b.vote_count - a.vote_count)[0] || hit;
}

export class Library {
  constructor(file, config, tmdb, notify) {
    this.store = new JsonStore(file, { files: {} });
    this.config = config;
    this.tmdb = tmdb;
    this.notify = notify;
    this.scanning = null;
    this.lastScan = 0;
  }

  get files() { return this.store.data.files; }
  get(fid) { return Object.hasOwn(this.files, fid) ? this.files[fid] : null; }
  forFilm(id) { return Object.entries(this.files).filter(([, f]) => f.film?.id === id).map(([fid, f]) => ({ fid, ...f })); }

  async #drives() {
    if (MAC) { // disques branchés, puis le dossier personnel
      const vols = await fsp.readdir('/Volumes').catch(() => []);
      return [...vols.map((v) => `/Volumes/${v}/`), os.homedir() + '/'];
    }
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => l + ':\\');
    const ok = await Promise.all(letters.map((d) => fsp.access(d).then(() => true, () => false)));
    return letters.filter((_, i) => ok[i]);
  }

  /** Dossiers suivis + dossiers « Films » trouvés à la racine de chaque disque branché. */
  async folders() {
    const drives = await this.#drives();
    const out = [];
    const add = (p, real, auto) => { if (!out.some((o) => o.real && real && o.real.toLowerCase() === real.toLowerCase())) out.push({ path: p, real, online: !!real, auto }); };
    for (const p of this.config.data.folders) {
      let real = fs.existsSync(p) ? p : null;
      // Un disque externe peut revenir avec une autre lettre.
      if (!MAC && !real && p.length > 3) real = drives.map((d) => d + p.slice(3)).find((q) => fs.existsSync(q)) || null;
      add(p, real, false);
    }
    if (this.config.data.autoFolders) {
      for (const d of drives) for (const n of AUTO_NAMES) if (!(MAC && n === 'Movies' && d.startsWith(os.homedir())) && fs.existsSync(d + n)) add(d + n, d + n, true);
    }
    return out;
  }

  scan() {
    this.scanning ??= this.#scan().finally(() => { this.scanning = null; this.lastScan = Date.now(); this.notify('library', { scanning: false }); });
    return this.scanning;
  }

  async #scan() {
    this.notify('library', { scanning: true });
    const folders = await this.folders();
    const min = this.config.data.minSizeMb * 1048576;
    const found = new Map();
    for (const f of folders) if (f.online) await this.#walk(f.real, f.real, found, min, 0);

    const files = this.files;
    const offlineTails = folders.filter((f) => !f.online).map((f) => f.path.slice(1).toLowerCase());
    for (const [fid, f] of Object.entries(files)) {
      if (found.has(fid)) continue;
      const tail = f.path.slice(1).toLowerCase();
      const unplugged = offlineTails.some((t) => tail.startsWith(t)) || !fs.existsSync(diskRoot(f.path));
      if (unplugged) f.online = false; else delete files[fid];
    }
    for (const [fid, f] of found) files[fid] = { film: null, manual: false, tried: false, addedAt: Date.now(), ...files[fid], ...f, online: true };
    this.store.save();
    this.notify('library', { scanning: true });

    if (!this.tmdb.ready) return;
    const todo = Object.values(files).filter((f) => !f.film && !f.manual && !f.tried && !f.episode);
    let done = 0;
    await Promise.all(Array.from({ length: 5 }, async () => {
      for (let f; (f = todo.pop());) {
        try {
          f.film = await this.#match(f);
          f.tried = true;
        } catch { /* hors connexion : on réessaiera au prochain passage */ }
        if (++done % 12 === 0) this.notify('library', { scanning: true });
      }
    }));
    this.store.save();
  }

  async #walk(dir, root, found, min, depth) {
    if (depth > 8) return;
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIR.test(e.name)) await this.#walk(full, root, found, min, depth + 1);
      } else if (e.isFile() && VIDEO.has(path.extname(e.name).toLowerCase()) && !SKIP_FILE.test(path.parse(e.name).name)) {
        let st;
        try { st = await fsp.stat(full); } catch { continue; }
        if (st.size < min) continue;
        // Identifiant sans la lettre du disque : la progression survit à un changement de lettre.
        const fid = crypto.createHash('sha1').update(full.slice(1).toLowerCase() + '|' + st.size).digest('hex').slice(0, 16);
        const p = parseName(path.parse(e.name).name);
        const parent = dir === root ? null : parseName(path.basename(dir));
        found.set(fid, { path: full, size: st.size, mtime: st.mtimeMs, title: p.title, year: p.year, episode: p.episode, parent: parent && !parent.episode ? { title: parent.title, year: parent.year } : null });
      }
    }
  }

  async #match(f) {
    const tries = [[f.title, f.year]];
    if (f.year) tries.push([`${f.title} ${f.year}`, null]); // « Wonder Woman 1984 »
    if (f.parent) tries.push([f.parent.title, f.parent.year]);
    if (!f.year && f.parent?.year) tries.unshift([f.title, f.parent.year]);
    for (const [title, year] of tries) {
      if (title.length < 2) continue;
      const hit = await searchMatch(this.tmdb, { include_adult: 'false' }, title, year);
      if (hit) return this.#card(hit);
    }
    return null;
  }

  #card(r) {
    return { id: r.id, title: r.title, year: (r.release_date || '').slice(0, 4), poster: r.poster_path || null, backdrop: r.backdrop_path || null };
  }

  /** Correction à la main : filmId = null pour « ce n'est pas un film du catalogue ». */
  async setMatch(fid, filmId) {
    const f = this.get(fid);
    if (!f) throw new Error('Fichier introuvable.');
    f.film = filmId ? this.#card(await this.tmdb.get(`/movie/${Number(filmId)}`)) : null;
    f.manual = true;
    this.store.save();
    this.notify('library', { scanning: false });
  }

  retryUnmatched() {
    for (const f of Object.values(this.files)) if (!f.film && !f.manual) f.tried = false;
  }
}
