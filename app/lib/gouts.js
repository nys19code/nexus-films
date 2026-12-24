// « Pour vous » : sélection calculée sur ce PC à partir des films vus, likés et favoris, des notes et de Ma liste.
const DAY = 86400_000;
const KEEP = 240;    // candidats dont on vérifie la disponibilité
const ENOUGH = 3;    // films vus nécessaires avant de proposer quelque chose

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Petit hasard stable sur la journée : la sélection bouge un peu d'un jour à l'autre. */
const daily = (id, day) => { let x = (id * 2654435761 + day * 40503) >>> 0; x ^= x >>> 13; x = Math.imul(x, 1274126177) >>> 0; return (x % 1000) / 1000; };
const mini = (r) => ({ id: r.id, title: r.title || r.original_title || '', year: (r.release_date || '').slice(0, 4), date: r.release_date || '', poster: r.poster_path || null, backdrop: r.backdrop_path || null, vote: r.vote_average || 0, votes: r.vote_count || 0, genres: r.genre_ids || [] });

export class Taste {
  constructor({ tmdb, store, whereOf }) { Object.assign(this, { tmdb, store, whereOf, running: null }); }

  /** Genres, réalisateurs et films proches d'un film vu (gardés 30 jours). */
  async #learn(id) {
    const hit = this.store.data.seeds[id];
    if (hit && Date.now() - hit.at < 30 * DAY) return hit;
    try {
      const r = await this.tmdb.get(`/movie/${id}`, { append_to_response: 'recommendations,credits' }, DAY);
      const recs = (r.recommendations?.results || []).filter((x) => x.poster_path && !x.adult);
      for (const x of recs) this.store.data.pool[x.id] = mini(x);
      const seed = { at: Date.now(), title: r.title, genres: (r.genres || []).map((g) => g.id), directors: (r.credits?.crew || []).filter((c) => c.job === 'Director').slice(0, 3).map((c) => ({ id: c.id, name: c.name })), recs: recs.map((x) => x.id) };
      this.store.data.seeds[id] = seed;
      this.store.save();
      return seed;
    } catch { return hit || null; }
  }

  async #directed(id) {
    const r = await this.tmdb.get(`/person/${id}/movie_credits`, {}, DAY).catch(() => null);
    return (r?.crew || []).filter((c) => c.job === 'Director' && c.poster_path && !c.adult).map(mini);
  }

  get(input) {
    const day = Math.floor(Date.now() / DAY);
    const base = JSON.stringify([input.services, input.region, input.disk]), size = Object.keys(input.seen).length + input.list.length;
    const key = JSON.stringify([day, base, input.list.map((f) => f.id), Object.keys(input.seen), input.ratings, input.likes.map((f) => f.id), input.favorites.map((f) => f.id)]);
    const { last } = this.store.data;
    if (last?.key === key) return last.out;
    if (this.running?.key !== key) {
      const job = this.#compute(input, day).then(({ out, complete }) => {
        if (complete) { this.store.data.last = { key, base, size, out }; this.store.save(); }
        return out;
      }).finally(() => { if (this.running?.key === key) this.running = null; });
      this.running = { key, job };
    }
    // Peu de changements : on montre tout de suite la sélection précédente, la nouvelle sera prête à la prochaine visite.
    if (last?.base === base && last.out.ready && Math.abs(last.size - size) <= 10) {
      this.running.job.catch(() => {});
      const known = new Set([...Object.keys(input.seen).map(Number), ...[...input.list, ...input.likes, ...input.favorites].map((f) => f.id)]), keep = (films) => films.filter((f) => !known.has(f.id));
      return { ...last.out, films: keep(last.out.films), rows: last.out.rows.map((r) => ({ ...r, films: keep(r.films) })).filter((r) => r.films.length > 2) };
    }
    return this.running.job;
  }

  async #compute({ seen, ratings, list, likes, favorites }, day) {
    const ids = Object.keys(seen).map(Number), basis = { seen: ids.length, rated: ids.filter((id) => ratings[id]).length };
    if (ids.length + list.length < ENOUGH) return { complete: false, out: { ready: false, basis, films: [], rows: [] } };

    // 1. Ce que chaque film dit de mes goûts : l'écart entre sa note et ma moyenne.
    const marks = ids.map((id) => ratings[id]).filter(Boolean);
    const mean = marks.length >= 5 ? marks.reduce((a, b) => a + b, 0) / marks.length : 3.2;
    const weight = new Map(ids.map((id) => [id, ratings[id] ? ratings[id] - mean + 0.35 : 0.5]));
    for (const f of list) if (!weight.has(f.id)) weight.set(f.id, 0.8);
    const loved = new Set([...likes, ...favorites].map((f) => f.id)); // un film liké ou favori compte autant qu'une très bonne note
    for (const [films, w] of [[likes, 1.2], [favorites, 1.8]]) for (const f of films) weight.set(f.id, Math.max(weight.get(f.id) ?? 0, w));
    const seeds = new Map((await Promise.all([...weight.keys()].map(async (id) => [id, await this.#learn(id)]))).filter(([, s]) => s));

    // 2. Genres et réalisateurs préférés.
    const genre = new Map(), director = new Map();
    const add = (map, k, w, extra) => { const x = map.get(k) || { sum: 0, n: 0, ...extra }; x.sum += w; x.n++; map.set(k, x); };
    for (const [id, s] of seeds) { for (const g of s.genres) add(genre, g, weight.get(id)); for (const d of s.directors) add(director, d.id, weight.get(id), { id: d.id, name: d.name }); }
    const favourites = [...director.values()].filter((d) => d.n >= 2 && d.sum / d.n > 0.4).sort((a, b) => b.sum / (b.n + 1.5) - a.sum / (a.n + 1.5)).slice(0, 6);
    const works = await Promise.all(favourites.map((d) => this.#directed(d.id)));

    // 3. Candidats : films proches de ceux que j'ai aimés, moins ceux proches de mes déceptions.
    const { pool } = this.store.data, skip = new Set([...ids, ...list.map((f) => f.id), ...loved]), found = new Map();
    const vote = (f, s, from) => {
      const c = found.get(f.id) || { f, sum: 0, n: 0, best: 0, from: null };
      c.sum += s; if (s > 0) c.n++; if (s > c.best) { c.best = s; c.from = from; }
      found.set(f.id, c);
    };
    for (const [id, s] of seeds) s.recs.forEach((x, rank) => { if (!skip.has(x) && pool[x]) vote(pool[x], weight.get(id) / (1 + rank * 0.06), { seed: id, title: s.title }); });
    favourites.forEach((d, i) => { for (const f of works[i]) if (!skip.has(f.id)) vote(f, 0.9 * d.sum / (d.n + 1.5), { director: d.id, name: d.name }); });
    const today = new Date().toISOString().slice(0, 10);
    const ranked = [...found.values()].filter((c) => c.sum > 0 && c.f.date && c.f.date <= today && c.f.votes >= 250 && c.f.vote >= 6.3).map((c) => {
      const quality = (c.f.vote * c.f.votes + 6.5 * 300) / (c.f.votes + 300);
      const likes = c.f.genres.map((g) => genre.get(g)).filter(Boolean).map((g) => g.sum / (g.n + 5));
      const taste = likes.length ? likes.reduce((a, b) => a + b, 0) / likes.length : 0;
      return { ...c, score: c.sum / c.n ** 0.35 * clamp((quality - 5.4) / 1.6, 0.1, 1.5) * (1 + clamp(taste * 0.8, -0.4, 0.4)) * (0.94 + 0.12 * daily(c.f.id, day)) };
    }).sort((a, b) => b.score - a.score).slice(0, KEEP);

    // 4. Où les regarder, puis un ordre varié : pas dix films d'affilée pour la même raison.
    let complete = true;
    await Promise.all(ranked.map(async (c) => {
      try { const w = await this.whereOf(c.f.id); c.on = w.mine.map((p) => p.key); c.disk = w.files.some((x) => x.online); } catch { c.on = []; c.disk = false; complete = false; }
    }));
    const show = (c) => ({ id: c.f.id, title: c.f.title, year: c.f.year, poster: c.f.poster, backdrop: c.f.backdrop, on: c.on, disk: c.disk, why: c.from.name ? `De ${c.from.name}` : `Comme ${c.from.title}` });
    const left = [...ranked], used = new Map(), films = [];
    const reason = (c) => c.from.seed || 'd' + c.from.director;
    while (left.length) {
      let at = 0, top = -1;
      left.forEach((c, i) => { const s = c.score * 0.8 ** (used.get(reason(c)) || 0); if (s > top) { top = s; at = i; } });
      const [c] = left.splice(at, 1);
      used.set(reason(c), (used.get(reason(c)) || 0) + 1);
      films.push(show(c));
    }

    // 5. Rangées « Parce que tu as aimé… », seulement avec des films regardables tout de suite.
    const ready = new Map(ranked.filter((c) => c.on.length || c.disk).map((c) => [c.f.id, c]));
    const rows = [], taken = new Set();
    const liked = [...seeds].filter(([id]) => (seen[id] || loved.has(id)) && weight.get(id) > 0.4).sort((a, b) => weight.get(b[0]) + daily(b[0], day) - weight.get(a[0]) - daily(a[0], day));
    const offer = (title, list, min) => {
      const fresh = list.filter((c) => c && !taken.has(c.f.id));
      if (fresh.length < min) return;
      for (const c of fresh) taken.add(c.f.id);
      rows.push({ title, films: fresh.slice(0, 20).map(show) });
    };
    favourites.forEach((d, i) => { if (rows.length < 2) offer(`De ${d.name}`, works[i].map((f) => ready.get(f.id)).sort((a, b) => (b?.score || 0) - (a?.score || 0)), 3); });
    for (const [, s] of liked) { if (rows.length >= 6) break; offer(`Parce que tu as aimé ${s.title}`, s.recs.map((x) => ready.get(x)), 5); }
    return { complete: complete && seeds.size === weight.size, out: { ready: true, basis, films, rows } };
  }
}
