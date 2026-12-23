// Plateformes : quel identifiant TMDB correspond à quelle appli, et comment ouvrir un film dessus.
// Les liens directs viennent de Wikidata (libre, sans clé). Sinon : recherche sur l'appli.
import { JsonStore } from './store.js';

const enc = encodeURIComponent;

export const SERVICES = [
  {
    key: 'netflix', name: 'Netflix', ids: [8, 175, 1796], color: '#E50914', fg: '#FFFFFF', bg: '#141414', hosts: ['netflix.com'],
    exact: (w, id) => w.P1874 && `https://www.netflix.com/watch/${w.P1874}`,
    search: (t) => `https://www.netflix.com/search?q=${enc(t)}`,
  },
  {
    key: 'disney', name: 'Disney+', ids: [337], color: '#1450F5', fg: '#FFFFFF', bg: '#0B1C4D', hosts: ['disneyplus.com'],
    exact: (w) => (w.P13902 && `https://www.disneyplus.com/browse/${w.P13902}`) || (w.P7595 && `https://www.disneyplus.com/movies/wd/${w.P7595}`),
    home: 'https://www.disneyplus.com/',
  },
  {
    key: 'prime', name: 'Prime Video', ids: [119, 9, 2100, 10], color: '#1A98FF', fg: '#04121E', bg: '#0F171E', hosts: ['primevideo.com', 'amazon.com', 'amazon.com.be', 'amazon.fr'],
    exact: (w) => { const v = w.P14462 || w.P14440; return v && `https://www.primevideo.com/detail/${v}`; },
    search: (t) => `https://www.primevideo.com/search/ref=atv_nb_sr?phrase=${enc(t)}`,
  },
  {
    key: 'max', name: 'HBO Max', ids: [1899, 384], color: '#6A35F0', fg: '#FFFFFF', bg: '#0A0F3D', hosts: ['hbomax.com', 'max.com'],
    home: 'https://play.hbomax.com/',
  },
  {
    key: 'appletv', name: 'Apple TV', ids: [350, 2], color: '#3A3A3F', fg: '#FFFFFF', bg: '#0B0B0C', hosts: ['tv.apple.com'],
    exact: (w, region) => w.P9586 && `https://tv.apple.com/${region.toLowerCase()}/movie/${w.P9586}`,
    search: (t, region) => `https://tv.apple.com/${region.toLowerCase()}/search?term=${enc(t)}`,
  },
];

// Services payants à l'acte : même appli, mais pas inclus dans l'abonnement.
const STORE_ONLY = new Set([10, 2]);

const byId = new Map(SERVICES.flatMap((s) => s.ids.map((id) => [id, s])));
export const serviceByKey = (key) => SERVICES.find((s) => s.key === key);

// Autres plateformes : recherche limitée à leur site (même principe que Nexus V3).
const DOMAINS = {
  'rtbf auvio': 'auvio.rtbf.be', 'rtl play': 'rtlplay.be', streamz: 'streamz.be', 'vtm go': 'vtmgo.be', 'vrt max': 'vrt.be',
  'be tv': 'betv.be', telenet: 'telenet.be', proximus: 'proximus.be', 'canal+': 'canalplus.com', paramount: 'paramountplus.com',
  arte: 'arte.tv', sooner: 'sooner.be', lacinetek: 'lacinetek.com', 'france tv': 'france.tv', tf1: 'tf1.fr', m6: 'm6.fr',
};

/** Clé stable d'un fournisseur TMDB : « netflix » pour une appli connue, « p461 » sinon. */
export function providerKey(p) {
  return byId.get(p.provider_id)?.key || 'p' + p.provider_id;
}

function describe(p) {
  const s = byId.get(p.provider_id);
  return { key: s?.key || 'p' + p.provider_id, name: STORE_ONLY.has(p.provider_id) || !s ? p.provider_name : s.name, logo: p.logo_path || null };
}

/** Trie les offres d'une région : mes applis, autres abonnements, gratuit, location/achat. */
export function sortOffers(region, mine) {
  const out = { mine: [], other: [], free: [], pay: [] };
  if (!region) return out;
  const push = (list, p) => { if (!list.some((x) => x.key === p.key)) list.push(p); };
  for (const p of region.flatrate || []) push(mine.includes(providerKey(p)) ? out.mine : out.other, describe(p));
  for (const p of [...(region.free || []), ...(region.ads || [])]) push(mine.includes(providerKey(p)) ? out.mine : out.free, describe(p));
  for (const p of [...(region.rent || []), ...(region.buy || [])]) push(out.pay, describe(p));
  out.mine.sort((a, b) => mine.indexOf(a.key) - mine.indexOf(b.key));
  // « HBO Max Amazon Channel » n'apporte rien si HBO Max est déjà dans mes applis.
  out.other = out.other.filter((o) => !/ (amazon|apple tv) channel$/i.test(o.name) || !out.mine.some((m) => o.name.startsWith(m.name)));
  return out;
}

const PROPS = ['P1874', 'P13902', 'P7595', 'P14462', 'P14440', 'P9586'];
const DAY = 86400_000;

export class Links {
  constructor(file, config, state) {
    this.store = new JsonStore(file, { ids: {} });
    this.config = config;
    this.state = state;
    this.pending = new Map();
  }

  /** Identifiants du film sur chaque plateforme. null si Wikidata ne répond pas. */
  async ids(tmdbId) {
    const hit = this.store.data.ids[tmdbId];
    if (hit) {
      const age = Date.now() - hit.at;
      if (age < (Object.keys(hit.w).length ? 60 : 7) * DAY) return hit.w;
    }
    if (this.pending.has(tmdbId)) return this.pending.get(tmdbId);
    const job = this.#query(tmdbId)
      .then((w) => { this.store.data.ids[tmdbId] = { at: Date.now(), w }; this.store.save(); return w; })
      .catch(() => hit?.w || null)
      .finally(() => this.pending.delete(tmdbId));
    this.pending.set(tmdbId, job);
    return job;
  }

  async #query(tmdbId) {
    const q = `SELECT ?p ?v WHERE { ?f wdt:P4947 "${Number(tmdbId)}" . VALUES ?p { ${PROPS.map((p) => 'wdt:' + p).join(' ')} } ?f ?p ?v }`;
    const res = await fetch('https://query.wikidata.org/sparql?format=json&query=' + enc(q), {
      headers: { 'User-Agent': 'film-hub/1.0', Accept: 'application/sparql-results+json' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error('wikidata ' + res.status);
    const w = {};
    for (const b of (await res.json()).results.bindings) {
      const value = b.v.value;
      if (/^[\w.:-]+$/.test(value)) w[b.p.value.split('/').pop()] ??= value;
    }
    return w;
  }

  /** { url, exact } : exact = ouvre directement le film ; sinon recherche ou accueil de l'appli. */
  async resolve(tmdbId, title, key, providerName) {
    const region = this.config.data.region;
    const saved = this.state.data.links[`${tmdbId}:${key}`];
    if (saved) return { url: saved, exact: true, saved: true };
    const s = serviceByKey(key);
    if (s) {
      const url = s.exact && s.exact((await this.ids(tmdbId)) || {}, region);
      if (url) return { url, exact: true };
      if (s.search) return { url: s.search(title, region), exact: false, mode: 'search' };
      return { url: s.home, exact: false, mode: 'home' };
    }
    const name = (providerName || '').toLowerCase();
    if (/amazon channel$/.test(name)) return { url: serviceByKey('prime').search(title), exact: false, mode: 'search' };
    if (/apple tv channel$/.test(name)) return { url: serviceByKey('appletv').search(title, region), exact: false, mode: 'search' };
    if (name.includes('youtube') || name.includes('google play')) return { url: `https://www.youtube.com/results?search_query=${enc(title + ' film')}`, exact: false, mode: 'search' };
    if (name.includes('rakuten')) return { url: `https://www.rakuten.tv/${region.toLowerCase()}/search?q=${enc(title)}`, exact: false, mode: 'search' };
    if (name.includes('mubi')) return { url: `https://mubi.com/search?query=${enc(title)}`, exact: false, mode: 'search' };
    const domain = Object.entries(DOMAINS).find(([k]) => name.includes(k))?.[1];
    const q = domain ? `site:${domain} "${title}"` : `"${title}" "${providerName || ''}" streaming`;
    return { url: `https://www.google.com/search?q=${enc(q)}`, exact: false, mode: 'web' };
  }

  /** Enregistre un lien collé à la main, seulement s'il pointe bien vers la plateforme. */
  saveManual(tmdbId, key, url) {
    const id = `${Number(tmdbId)}:${key}`;
    if (!url) { delete this.state.data.links[id]; this.state.save(); return; }
    let u;
    try { u = new URL(url.trim()); } catch { throw new Error("Ce n'est pas un lien valide."); }
    const s = serviceByKey(key);
    if (u.protocol !== 'https:' || (s && !s.hosts.some((h) => u.hostname === h || u.hostname.endsWith('.' + h)))) {
      throw new Error(`Ce lien ne mène pas à ${s ? s.name : 'cette plateforme'}.`);
    }
    this.state.data.links[id] = u.href;
    this.state.save();
  }
}
