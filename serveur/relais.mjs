// Relais TMDB : garde la clé sur le serveur et ne répond qu'aux demandes dont Nexus a besoin.
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { Refus, reglage } from './commun.mjs';

const KEY = (process.env.TMDB_KEY || '').trim();
const API = process.env.TMDB_API || 'https://api.themoviedb.org/3';
const PER_SECOND = reglage('TMDB_PAR_SECONDE', 30); // demandes envoyées à TMDB, tout le monde compris
const CACHE_BYTES = reglage('CACHE_MO', 128) * 1048576;
const QUEUE_MAX = 2000, HOUR = 3600_000, STALE = 7 * 24 * HOUR;
export const cleValable = /^[0-9a-f]{32}$|^eyJ[\w.-]{60,}$/.test(KEY);

/* ---------- ce qui est permis ---------- */
const ID = '[1-9]\\d{0,8}';
const LANG = /^[a-z]{2}(-[A-Z]{2})?$/, PAGE = /^([1-9]\d?|[1-4]\d\d|500)$/, DATE = /^\d{4}-\d\d-\d\d$/, REGION = /^[A-Z]{2}$/, FALSE = /^false$/;
const LANGS = /^([a-z]{2}|null)(,([a-z]{2}|null)){0,5}$/, IDS = /^\d{1,7}([|,]\d{1,7}){0,60}$/;
const PARTS = new Set(['credits', 'videos', 'images', 'recommendations', 'keywords', 'watch/providers']);
const parts = { test: (v) => v.split(',').every((p) => PARTS.has(p)) };
const lang = { language: LANG };
const ROUTES = [
  [`/movie/${ID}`, { ...lang, append_to_response: parts, include_image_language: LANGS, include_video_language: LANGS }, 12],
  [`/movie/${ID}/watch/providers`, lang, 12],
  [`/person/${ID}/movie_credits`, lang, 48],
  [`/collection/${ID}`, lang, 48],
  ['/search/movie', { ...lang, query: /^[^\0-\x1f]{1,200}$/u, page: PAGE, region: REGION, year: /^\d{4}$/, include_adult: FALSE }, 6],
  ['/discover/movie', { ...lang, page: PAGE, include_adult: FALSE, sort_by: /^[a-z_]{3,40}\.(asc|desc)$/, watch_region: REGION, with_watch_providers: IDS, with_genres: IDS,
    with_watch_monetization_types: /^[a-z|]{3,40}$/, 'primary_release_date.lte': DATE, 'primary_release_date.gte': DATE, 'vote_count.gte': /^\d{1,6}$/ }, 6],
  ['/trending/movie/week', { ...lang, page: PAGE, include_adult: FALSE }, 6],
  ['/watch/providers/movie', { ...lang, watch_region: REGION }, 24],
  ['/configuration', lang, 24],
].map(([p, params, hours]) => ({ path: new RegExp(`^${p}$`), params, ttl: hours * HOUR }));

/** Renvoie l'adresse nettoyée, ou null si la demande ne sert pas à Nexus. */
export function allowed(path, search) {
  const route = ROUTES.find((r) => r.path.test(path));
  if (!route) return null;
  const q = new URLSearchParams();
  for (const [k, v] of search) {
    if (!Object.hasOwn(route.params, k) || q.has(k) || !route.params[k].test(v)) return null;
    q.set(k, v);
  }
  q.sort();
  return { id: `${path}?${q}`, path, q, ttl: route.ttl };
}

/* ---------- réponses gardées en mémoire, compressées ---------- */
const cache = new Map(), pending = new Map(), gzip = promisify(zlib.gzip);
let bytes = 0;
const drop = (id) => { const c = cache.get(id); if (c) { bytes -= c.body.length + 400; cache.delete(id); } };
function keep(id, body) {
  drop(id); cache.set(id, { body, at: Date.now() }); bytes += body.length + 400;
  for (const old of cache.keys()) { if (bytes <= CACHE_BYTES) break; drop(old); }
}

/* ---------- TMDB ---------- */
const queue = [];
let tokens = PER_SECOND;
const pump = () => { while (tokens > 0 && queue.length) { tokens--; queue.shift()(); } };
setInterval(() => { tokens = PER_SECOND; pump(); }, 1000).unref();

async function ask({ path, q }) {
  if (queue.length >= QUEUE_MAX) throw new Refus(503, 'Trop de monde en ce moment.', 5);
  const params = new URLSearchParams(q), headers = { Accept: 'application/json' };
  if (KEY.length > 60) headers.Authorization = 'Bearer ' + KEY; else params.set('api_key', KEY);
  for (let attempt = 0; ; attempt++) {
    await new Promise((r) => { queue.push(r); pump(); });
    let res, body;
    try { res = await fetch(`${API}${path}?${params}`, { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) }); body = Buffer.from(await res.arrayBuffer()); } catch { throw new Refus(502, 'TMDB ne répond pas.'); }
    if (res.ok) return gzip(body);
    if (res.status === 404) throw new Refus(404, 'Introuvable.');
    if (res.status === 429 && attempt < 2) { await new Promise((r) => setTimeout(r, 1000 * Math.min(5, Number(res.headers.get('retry-after')) || attempt + 1))); continue; }
    if (res.status === 401) console.error('TMDB refuse la clé du serveur.');
    throw new Refus(502, 'TMDB a répondu par une erreur.');
  }
}

export async function answer(want) {
  const hit = cache.get(want.id), age = hit ? Date.now() - hit.at : Infinity;
  if (hit) { cache.delete(want.id); cache.set(want.id, hit); } // les plus demandées partent en dernier
  if (age < want.ttl) return hit.body;
  if (!pending.has(want.id)) pending.set(want.id, ask(want).then((b) => { keep(want.id, b); return b; }).finally(() => pending.delete(want.id)));
  try { return await pending.get(want.id); } catch (e) { if (hit && age < STALE && e.status !== 404) return hit.body; throw e; }
}
