// Trophées : ce qu'il faut faire pour chacun, et où on en est. L'image porte le nom de l'identifiant (public/assets/trophees/).
import { GENRES } from './genres.js';
import { providerKey } from './services.js';

const DAY = 86400_000, HOURS = 240;
const TV = 10770, CHRISTMAS = 207317;

/** Compteurs : on leur donne les films un par un, dans l'ordre où ils ont été vus ; ils rendent le total. */
const count = (test) => () => { let n = 0; return (f) => (test(f) ? ++n : n); };
const sum = (value) => () => { let n = 0; return (f) => (n += value(f)); };
const kinds = (values) => () => { const s = new Set(); return (f) => { for (const v of values(f)) s.add(v); return s.size; }; };
const most = (values) => () => { const m = new Map(); let best = 0; return (f) => { for (const v of values(f)) { m.set(v, (m.get(v) || 0) + 1); best = Math.max(best, m.get(v)); } return best; }; };

const GOALS = { 28: 50, 12: 50, 878: 50, 35: 50, 16: 30, 18: 30, 10751: 30, 53: 30, 14: 30, 80: 20, 10749: 20, 27: 20, [TV]: 5 };
const OF = { 27: 'd’horreur', 10749: 'd’amour', 28: 'd’action', 12: 'd’aventure', 878: 'de science-fiction', 14: 'fantastiques', 16: 'd’animation', 10751: 'à voir en famille', 10752: 'de guerre', 36: 'historiques', 10402: 'sur la musique', 80: 'policiers ou de gangsters', 9648: 'à mystère' };
const what = (g, n) => (g.id === 35 ? `${n} comédies` : g.id === 53 ? `${n} thrillers` : g.id === 18 ? `${n} drames` : g.id === 37 ? `${n} westerns` : g.id === 99 ? `${n} documentaires` : g.id === TV ? `${n} téléfilms` : `${n} films ${OF[g.id]}`);

const SAGAS = [
  ['star-wars', 'Star Wars', [10], 'la saga Star Wars'], ['seigneur-des-anneaux', 'Le Seigneur des Anneaux', [119, 121938], 'le Seigneur des Anneaux et du Hobbit'],
  ['harry-potter', 'Harry Potter', [1241], 'la saga Harry Potter'], ['pirates-des-caraibes', 'Pirates des Caraïbes', [295], 'la saga Pirates des Caraïbes'],
  ['jurassic', 'Jurassic', [328], 'Jurassic Park et Jurassic World'], ['fast-and-furious', 'Fast & Furious', [9485], 'la saga Fast & Furious'],
  ['mission-impossible', 'Mission : Impossible', [87359], 'la saga Mission : Impossible'], ['james-bond', 'James Bond', [645], 'la saga James Bond', 15],
  ['indiana-jones', 'Indiana Jones', [84], 'la saga Indiana Jones'], ['matrix', 'Matrix', [2344], 'la saga Matrix'], ['retour-vers-le-futur', 'Retour vers le futur', [264], 'la trilogie Retour vers le futur'],
  ['dark-knight', 'The Dark Knight', [263], 'la trilogie du Chevalier noir'], ['avatar', 'Avatar', [87096], 'la saga Avatar'], ['dune', 'Dune', [726871], 'la saga Dune'],
  ['toy-story', 'Toy Story', [10194], 'la saga Toy Story'], ['planete-des-singes', 'La Planète des singes', [173710], 'la nouvelle saga La Planète des singes'], ['rocky', 'Rocky', [1575, 553717], 'les sagas Rocky et Creed'],
];

/** La petite description de chaque trophée. */
const TEXTS = {
  'films-10': 'Le début de l’aventure : tes dix premiers films.',
  'films-50': 'Cinquante films au compteur, le cinéma devient une habitude.',
  'films-100': 'Cent films vus. Tu connais les génériques de fin par cœur.',
  'films-250': 'À ce stade, tu pourrais tenir la cabine de projection.',
  'films-500': 'Cinq cents films : on vient te demander quoi regarder.',
  'films-1000': 'Mille films. Peu de gens vont jusque-là.',
  'notes-50': 'Ton avis compte : cinquante films passés au crible.',
  'notes-500': 'Cinq cents verdicts rendus. Les réalisateurs tremblent.',
  'cinq-etoiles': 'Tes films parfaits, ceux que tu défendras toujours.',
  'navets': 'Il fallait bien que quelqu’un les regarde jusqu’au bout.',
  'nuancier': 'D’une demi-étoile à cinq : tu sais tout nuancer.',
  'horreur': 'Portes qui grincent, caves sombres et lumières qui s’éteignent.',
  'romance': 'Coups de foudre, grands discours et baisers sous la pluie.',
  'action': 'Explosions, poursuites et héros qui ne se retournent jamais.',
  'aventure': 'Cartes au trésor, jungles perdues et grands voyages.',
  'science-fiction': 'Vaisseaux, robots et mondes qui n’existent pas encore.',
  'comedie': 'Pour les fous rires, les gaffes et les répliques cultes.',
  'fantastique': 'Magie, créatures étranges et royaumes lointains.',
  'thriller': 'Tension, fausses pistes et retournements de dernière minute.',
  'animation': 'Dessins, images de synthèse et personnages qui prennent vie.',
  'drame': 'Des histoires fortes, et quelques mouchoirs à portée de main.',
  'crime': 'Gangsters, braquages et enquêtes qui tournent mal.',
  'mystere': 'Des indices, des secrets et une vérité bien cachée.',
  'famille': 'Des films à partager sur le canapé, petits et grands.',
  'guerre': 'Le courage et la peur, au cœur des grands conflits.',
  'western': 'Duels au soleil, saloons et chevauchées dans la poussière.',
  'histoire': 'De grands moments du passé racontés au cinéma.',
  'musique': 'Concerts, comédies musicales et vies de musiciens.',
  'documentaire': 'Le monde réel, souvent plus surprenant que la fiction.',
  'telefilm': 'Des films faits pour la télé, parfaits un dimanche après-midi.',
  'marvel': 'Super-héros, super-vilains et scènes après le générique.',
  'star-wars': 'Sabres laser, Jedi et Sith, de la première à la dernière bataille.',
  'seigneur-des-anneaux': 'De la Comté au Mordor, avec un détour par la Montagne Solitaire.',
  'harry-potter': 'Toutes les années à Poudlard, du premier sortilège à la bataille finale.',
  'pirates-des-caraibes': 'Cap sur les Caraïbes avec le capitaine Jack Sparrow.',
  'jurassic': 'Des dinosaures, un parc et toujours une mauvaise idée.',
  'fast-and-furious': 'Des voitures, des cascades et la famille avant tout.',
  'mission-impossible': 'Ethan Hunt, des masques et des cascades de plus en plus folles.',
  'james-bond': 'Gadgets, smoking et martini, au service de Sa Majesté.',
  'indiana-jones': 'Un chapeau, un fouet et des trésors bien gardés.',
  'matrix': 'Pilule rouge ou pilule bleue, à toi de choisir.',
  'retour-vers-le-futur': 'Une DeLorean, un éclair et trois voyages dans le temps.',
  'dark-knight': 'Gotham, le Joker, Bane et le Batman de Christopher Nolan.',
  'avatar': 'Direction Pandora, parmi les Na’vi.',
  'dune': 'Les sables d’Arrakis, l’Épice et les vers géants.',
  'toy-story': 'Woody, Buzz et des jouets qui ont une vie bien à eux.',
  'planete-des-singes': 'César et les siens, de la révolte au nouveau royaume.',
  'rocky': 'De Rocky Balboa à Adonis Creed, jamais au tapis.',
  'netflix': 'Tes films vus qui sont sur Netflix, même si tu les as regardés ailleurs.',
  'prime': 'Tes films vus qui sont sur Prime Video, même si tu les as regardés ailleurs.',
  'disney': 'Tes films vus qui sont sur Disney+, même si tu les as regardés ailleurs.',
  'marathon': 'Dix jours et dix nuits de cinéma, mis bout à bout.',
  'endurance': 'Pour les films si longs qu’il faut prévoir un entracte.',
  'chefs-d-oeuvre': 'Les films que presque tout le monde a adorés.',
  'globe-trotteur': 'Le tour du monde sans quitter le canapé.',
  'voyageur-du-temps': 'Des vieux classiques aux sorties récentes, à travers les époques.',
  'fidele': 'Quand un réalisateur te plaît, tu ne le lâches plus.',
  'touche-a-tout': 'Un peu de tout, sans jamais bouder un genre.',
  'noel': 'Neige, lutins et chocolat chaud, même en plein été.',
  'collectionneur': 'Ta collection commence à prendre de la place.',
  'platine': 'Le trophée ultime, celui qui récompense tous les autres.',
};

const LIST = [
  ...[[10, 'Premier ticket'], [50, 'Cinéphile'], [100, 'Centurion'], [250, 'Projectionniste'], [500, 'Maître du 7e art'], [1000, 'Légende']].map(([n, name]) => ({ id: 'films-' + n, group: 'films', name, text: `Voir ${n} films`, goal: n, make: count(() => true) })),
  { id: 'notes-50', group: 'notes', name: 'Critique', text: 'Noter 50 films', goal: 50, rated: true, make: count((f) => f.rating) },
  { id: 'notes-500', group: 'notes', name: 'Grand jury', text: 'Noter 500 films', goal: 500, rated: true, make: count((f) => f.rating) },
  { id: 'cinq-etoiles', group: 'notes', name: 'Coups de cœur', text: 'Mettre 5 étoiles à 10 films', goal: 10, rated: true, make: count((f) => f.rating === 5) },
  { id: 'navets', group: 'notes', name: 'Navets', text: 'Mettre 1 étoile ou moins à 10 films', goal: 10, rated: true, make: count((f) => f.rating > 0 && f.rating <= 1) },
  { id: 'nuancier', group: 'notes', name: 'Toutes les notes', text: 'Utiliser les 10 notes, d’une demi-étoile à 5 étoiles', goal: 10, unit: 'notes', rated: true, make: kinds((f) => (f.rating ? [f.rating] : [])) },
  ...GENRES.map((g) => { const goal = GOALS[g.id] || 10; return { id: g.slug, group: 'genres', name: g.name, text: `Voir ${what(g, goal)}`, goal, genre: g.id, make: count((f) => f.genres.includes(g.id)) }; }),
  { id: 'marvel', group: 'sagas', name: 'Marvel', text: 'Voir 30 films Marvel', goal: 30, make: count((f) => f.marvel) },
  ...SAGAS.map(([id, name, sets, long, goal]) => ({ id, group: 'sagas', name, sets, long, goal, make: count((f) => sets.includes(f.saga)) })),
  ...[['netflix', 'Netflix'], ['prime', 'Prime Video'], ['disney', 'Disney+']].map(([key, name]) => ({ id: key, group: 'applis', name, text: `Voir 50 films du catalogue ${name}`, goal: 50, make: count((f) => f.apps.includes(key)) })),
  { id: 'marathon', group: 'defis', name: 'Marathon', text: 'Cumuler 10 jours entiers de films, soit 240 heures', goal: HOURS, unit: 'h', make: sum((f) => f.time / 60) },
  { id: 'endurance', group: 'defis', name: 'Endurance', text: 'Voir 10 films de plus de 2 h 30', goal: 10, make: count((f) => f.time >= 150) },
  { id: 'chefs-d-oeuvre', group: 'defis', name: 'Chefs-d’œuvre', text: 'Voir 25 films notés 8 sur 10 ou plus par le public', goal: 25, make: count((f) => f.vote >= 8) },
  { id: 'globe-trotteur', group: 'defis', name: 'Globe-trotteur', text: 'Voir des films venus de 10 pays différents', goal: 10, unit: 'pays', make: kinds((f) => f.countries) },
  { id: 'voyageur-du-temps', group: 'defis', name: 'Voyageur du temps', text: 'Voir des films de 7 décennies différentes', goal: 7, unit: 'décennies', make: kinds((f) => (f.year ? [Math.floor(f.year / 10)] : [])) },
  { id: 'fidele', group: 'defis', name: 'Fidèle', text: 'Voir 6 films du même réalisateur', goal: 6, make: most((f) => f.directors) },
  { id: 'touche-a-tout', group: 'defis', name: 'Touche-à-tout', text: `Voir au moins un film dans ${GENRES.length - 1} catégories`, goal: GENRES.length - 1, unit: 'catégories', make: kinds((f) => f.genres.filter((g) => g !== TV && GENRES.some((x) => x.id === g))) },
  { id: 'noel', group: 'defis', name: 'Esprit de Noël', text: 'Voir 10 films de Noël', goal: 10, make: count((f) => f.christmas) },
  { id: 'collectionneur', group: 'defis', name: 'Collectionneur', text: 'Débloquer 25 trophées', goal: 25, unit: 'trophées', meta: true },
  { id: 'platine', group: 'defis', name: 'Platine', text: 'Débloquer tous les autres trophées', unit: 'trophées', meta: true },
];
LIST.at(-1).goal = LIST.length - 1;

export class Trophies {
  constructor({ tmdb, store, region }) { Object.assign(this, { tmdb, store, region, jobs: new Map() }); }

  /** Ce qu'il faut savoir d'un film : gardé sur le disque, revu tous les 20 jours pour les plateformes. */
  #learn(id) {
    if (!this.jobs.has(id)) this.jobs.set(id, this.#fetch(id).finally(() => this.jobs.delete(id)));
    return this.jobs.get(id);
  }
  async #fetch(id) {
    const old = this.store.data.films[id];
    try {
      const r = await this.tmdb.get('/movie/' + id, { append_to_response: 'credits,keywords,watch/providers' }, DAY);
      const offers = r['watch/providers']?.results?.[this.region()] || {};
      const apps = ['flatrate', 'free', 'ads'].flatMap((k) => offers[k] || []).map(providerKey);
      this.store.data.films[id] = {
        at: Date.now(), genres: (r.genres || []).map((g) => g.id), saga: r.belongs_to_collection?.id || 0, time: r.runtime || 0, vote: r.vote_count > 300 ? r.vote_average : 0,
        year: Number((r.release_date || '').slice(0, 4)) || 0, countries: r.origin_country?.length ? r.origin_country.slice(0, 1) : (r.production_countries || []).slice(0, 1).map((c) => c.iso_3166_1),
        directors: (r.credits?.crew || []).filter((c) => c.job === 'Director').map((c) => c.id), marvel: (r.production_companies || []).some((c) => /^marvel/i.test(c.name)),
        christmas: (r.keywords?.keywords || []).some((k) => k.id === CHRISTMAS), apps: [...new Set([...(old?.apps || []), ...apps])], // un film qui quitte une appli compte toujours
      };
      this.store.save();
    } catch (e) {
      if (!old && e.code === 'notfound') this.store.data.films[id] = { at: Date.now(), genres: [], saga: 0, time: 0, vote: 0, year: 0, countries: [], directors: [], apps: [] }; // retiré du catalogue
    }
  }
  async #saga(t) {
    const old = this.store.data.sagas[t.id];
    if (old && Date.now() - old.at < 7 * DAY) return old.films;
    try {
      const today = new Date().toISOString().slice(0, 10);
      const sets = await Promise.all(t.sets.map((id) => this.tmdb.get('/collection/' + id, {}, DAY)));
      const films = sets.flatMap((c) => c.parts || []).filter((p) => p.release_date && p.release_date <= today).sort((a, b) => a.release_date.localeCompare(b.release_date))
        .map((p) => ({ id: p.id, title: p.title, year: p.release_date.slice(0, 4), poster: p.poster_path || null, backdrop: p.backdrop_path || null }));
      this.store.data.sagas[t.id] = { at: Date.now(), films };
      this.store.save();
      return films;
    } catch { return old?.films || null; }
  }

  /** seen : { film: date }. ratings : { film: note sur 5 }. kept : trophées déjà gagnés { id: { goal, at } }, mis à jour ici. */
  async get(seen, ratings, kept) {
    const ids = Object.keys(seen), facts = this.store.data.films;
    const fresh = Promise.all(ids.filter((id) => !facts[id]).map((id) => this.#learn(id)));
    for (const id of ids) if (facts[id] && Date.now() - facts[id].at > 20 * DAY) this.#learn(id); // sans attendre
    const parts = new Map(await Promise.all(LIST.filter((t) => t.sets).map(async (t) => [t.id, await this.#saga(t)])));
    await fresh;
    const films = ids.map((id) => ({ ...facts[id], seen: seen[id], rating: ratings[id] || 0 })).filter((f) => f.genres).sort((a, b) => a.seen - b.seen);
    const complete = films.length === ids.length;
    const out = LIST.filter((t) => !t.meta).map((t) => {
      const list = parts.get(t.id), full = t.goal || list?.length || 0, won = kept[t.id];
      const goal = won ? won.goal : full; // une suite sortie après coup ne fait pas perdre le trophée
      const step = t.make();
      let value = 0, at = null;
      for (const f of films) { value = step(f); if (at === null && goal && value >= goal) at = f.seen; }
      if (at !== null && t.rated) at = won?.at || Date.now(); // une note n'a pas de date : on garde le jour où le trophée est tombé
      const n = won && list ? goal : list?.length, text = t.text || (t.goal ? `Voir ${t.goal} films de ${t.long}` : `Voir ${n ? `les ${n} films de ` : ''}${t.long}`).replace('de le ', 'du ').replace('de les ', 'des ');
      return { id: t.id, group: t.group, name: t.name, note: TEXTS[t.id], text, unit: t.unit || 'films', goal, value: Math.floor(value), at, ...(t.genre && { genre: t.genre }), ...(list && { films: list }) };
    });
    const dates = () => out.filter((t) => t.at !== null).map((t) => t.at).sort((a, b) => a - b);
    for (const t of LIST.filter((x) => x.meta)) { const d = dates(), goal = kept[t.id]?.goal || t.goal; out.push({ id: t.id, group: t.group, name: t.name, note: TEXTS[t.id], text: t.text, unit: t.unit, goal, value: d.length, at: d[goal - 1] ?? null }); } // de nouveaux trophées ne font pas perdre le platine
    if (complete) for (const t of out) { if (t.at !== null) kept[t.id] ||= { goal: t.goal, ...(LIST.find((x) => x.id === t.id).rated && { at: t.at }) }; else delete kept[t.id]; }
    return { trophies: out, complete };
  }
}
