// Client TMDB : mêmes API, langue, région et tailles d'images que Nexus.
const API = process.env.TMDB_API || 'https://api.themoviedb.org/3';
const HOUR = 3600_000;
const MAX_ENTRIES = 3000;
const MAX_PARALLEL = 12;
const RELAY_DOWN = 'Le serveur de Nexus ne répond pas. Vérifie ta connexion, réessaie plus tard, ou mets ta propre clé TMDB dans les réglages.';

export class TmdbError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export class Tmdb {
  constructor(config) {
    this.config = config;
    this.cache = new Map();
    this.pending = new Map();
    this.running = 0;
    this.queue = [];
  }

  /** La clé choisie dans les réglages, sinon celle livrée avec l'installateur (app/defaut.json). */
  get key() { return this.config.data.tmdbKey || this.shipped || ''; }
  /** Sans clé, on passe par le relais de Nexus, s'il y en a un : c'est lui qui garde la clé. */
  get relay() { return this.key ? '' : this.shippedRelay || ''; }
  get ready() { return !!(this.key || this.relay); }
  clear() { this.cache.clear(); }

  async get(path, params = {}, ttl = 6 * HOUR) {
    const { key, relay } = this;
    if (!key && !relay) throw new TmdbError('nokey', 'Clé TMDB non configurée');
    const query = new URLSearchParams({ language: this.config.data.language, ...params });
    query.sort();
    const id = `${path}?${query}`;
    const hit = this.cache.get(id);
    if (hit && Date.now() - hit.at < ttl) return hit.data;
    if (this.pending.has(id)) return this.pending.get(id);
    const job = this.#fetch(path, query, key, relay)
      .then((data) => {
        this.cache.delete(id);
        this.cache.set(id, { at: Date.now(), data });
        if (this.cache.size > MAX_ENTRIES) this.cache.delete(this.cache.keys().next().value);
        return data;
      })
      .catch((e) => { if (hit && e.code !== 'auth') return hit.data; throw e; })
      .finally(() => this.pending.delete(id));
    this.pending.set(id, job);
    return job;
  }

  async #slot() {
    if (this.running >= MAX_PARALLEL) await new Promise((r) => this.queue.push(r));
    this.running++;
  }

  async #fetch(path, query, key, relay) {
    const headers = { Accept: 'application/json' };
    const q = new URLSearchParams(query);
    if (relay) headers['User-Agent'] = 'NexusFilms'; else if (key.length > 60) headers.Authorization = 'Bearer ' + key; else q.set('api_key', key);
    await this.#slot();
    try {
      for (let attempt = 0; ; attempt++) {
        let res;
        try {
          res = await fetch(`${relay || API}${path}?${q}`, { headers, signal: AbortSignal.timeout(12_000) });
        } catch {
          throw new TmdbError('network', relay ? RELAY_DOWN : 'Catalogue injoignable. Vérifie ta connexion internet.');
        }
        if (res.ok) return await res.json();
        if (res.status === 401 && !relay) throw new TmdbError('auth', 'La clé TMDB est refusée. Vérifie-la dans les réglages.');
        if (res.status === 404) throw new TmdbError('notfound', "Ce film n'existe pas dans le catalogue.");
        if (res.status === 429 && attempt < 2) {
          await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get('retry-after')) || attempt + 1)));
          continue;
        }
        if (relay) throw new TmdbError('http', res.status === 429 ? 'Beaucoup de demandes d\'un coup. Réessaie dans une minute.' : RELAY_DOWN);
        throw new TmdbError('http', `Le catalogue a répondu par une erreur (${res.status}).`);
      }
    } finally {
      this.running--;
      this.queue.shift()?.();
    }
  }

  async list(path, params, ttl) {
    const res = await this.get(path, { include_adult: 'false', ...params }, ttl);
    return {
      films: (res.results || []).filter((r) => r.poster_path || r.backdrop_path).map(slim),
      page: res.page || 1,
      pages: Math.min(res.total_pages || 1, 500),
    };
  }

  async film(id) {
    const r = await this.get(`/movie/${id}`, {
      append_to_response: 'credits,videos,images,recommendations,watch/providers',
      include_image_language: 'fr,en,null',
      include_video_language: 'fr,en,null',
    });
    const film = slim(r);
    film.genres = (r.genres || []).map((g) => g.name);
    film.runtime = r.runtime || 0;
    film.tagline = r.tagline || '';
    film.original = r.original_title && r.original_title !== film.title ? r.original_title : '';
    film.directors = (r.credits?.crew || []).filter((c) => c.job === 'Director').map((c) => c.name);
    film.cast = (r.credits?.cast || []).slice(0, 12).map((c) => ({ name: c.name, role: c.character || '', photo: c.profile_path || null }));
    const logos = r.images?.logos || [];
    film.logo = (logos.find((l) => l.iso_639_1 === 'fr') || logos.find((l) => l.iso_639_1 === 'en') || logos[0])?.file_path || null;
    const videos = (r.videos?.results || []).filter((v) => v.site === 'YouTube');
    const trailers = videos.filter((v) => v.type === 'Trailer');
    film.trailer = (trailers.find((v) => v.iso_639_1 === 'fr') || trailers[0] || videos[0])?.key || null;
    film.similar = (r.recommendations?.results || []).filter((x) => x.poster_path).slice(0, 18).map(slim);
    if (!film.overview) {
      const en = await this.get(`/movie/${id}`, { language: 'en-US' }).catch(() => null);
      film.overview = en?.overview || '';
    }
    film.providers = r['watch/providers']?.results?.[this.config.data.region] || null;
    return film;
  }

  async providers(id) {
    const r = await this.get(`/movie/${id}/watch/providers`, {}, 12 * HOUR);
    return r.results?.[this.config.data.region] || null;
  }
}

export function slim(r) {
  return {
    id: r.id,
    title: r.title || r.original_title || '',
    year: (r.release_date || '').slice(0, 4),
    date: r.release_date || '',
    vote: r.vote_count > 5 ? Math.round(r.vote_average * 10) / 10 : 0,
    overview: r.overview || '',
    poster: r.poster_path || null,
    backdrop: r.backdrop_path || null,
    main: (r.genre_ids || r.genres?.map((g) => g.id))?.[0] || 0,
  };
}
