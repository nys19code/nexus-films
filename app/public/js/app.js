import { $, fill, host, windowButtons, h, icon, img, api, toast, dialog, runtime, size, plural } from './ui.js';
import { openPlayer } from './player.js';

const page = $('#page');
const S = { config: null, library: [], scanning: false, list: [], seen: {}, history: [], profile: { name: '', photo: 0 }, avatars: [] };
const mem = new Map();      // pages déjà chargées, pour un retour en arrière immédiat
const where = new Map();    // film → où le regarder
const scrolls = new Map();
let route = 0;              // change à chaque navigation : ignore les réponses en retard

const remember = async (key, load, ttl = 600_000) => {
  const hit = mem.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.data;
  const data = await load();
  mem.set(key, { at: Date.now(), data });
  return data;
};
const known = (key) => S.config.known.find((k) => k.key === key);
const inList = (id) => S.list.some((f) => f.id === id);
const onDisk = (id) => S.library.filter((f) => f.film?.id === id);

/* ---------- plateformes ---------- */
function provLogo(p) {
  if (p.logo) return h('img', { src: img(p.logo, 'prov'), alt: '', loading: 'lazy' });
  const k = known(p.key);
  return k ? h('img.svg', { src: k.logo, alt: '' }) : h('span', p.name.slice(0, 1));
}

/** Petites pastilles posées sur l'affiche : applis + disque. */
function badges(w) {
  const out = w.mine.slice(0, 3).map((p) => h('span.badge', { title: p.name }, provLogo(p)));
  const file = w.files.find((f) => f.online) || w.files[0];
  if (file) out.push(h('span.badge.disk' + (file.online ? '' : '.off'), { title: file.online ? 'Sur ton disque' : 'Sur un disque débranché' }, icon('disk')));
  return out;
}
const whereText = (w) => {
  const names = w.mine.map((p) => p.name);
  if (w.files.length) names.push(w.files.some((f) => f.online) ? 'Disque' : 'Disque débranché');
  if (names.length) return names.join(', ');
  if (w.free.length) return `Gratuit : ${w.free[0].name}`;
  if (w.other.length) return `Ailleurs : ${w.other[0].name}`;
  return w.pay.length ? 'Location ou achat' : 'Pas en streaming';
};

let queue = new Map(), timer = null;
const seer = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { seer.unobserve(e.target); askWhere(e.target._id, e.target._paint); }
}, { rootMargin: '300px' });
function askWhere(id, paint) {
  if (where.has(id)) return paint(where.get(id));
  if (!queue.has(id)) queue.set(id, []);
  queue.get(id).push(paint);
  timer ??= setTimeout(async () => {
    const batch = queue; queue = new Map(); timer = null;
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += 40) {
      const out = await api('where?ids=' + ids.slice(i, i + 40)).catch(() => ({}));
      for (const [k, w] of Object.entries(out)) { where.set(Number(k), w); for (const p of batch.get(Number(k)) || []) p(w); }
    }
  }, 50);
}

/** Meilleure façon de voir le film : une de mes applis, sinon le disque, sinon gratuit. */
function best(w) {
  if (w.mine.length) return { kind: 'app', app: w.mine[0] };
  const file = w.files.find((f) => f.online);
  if (file) return { kind: 'file', file };
  if (w.free.length) return { kind: 'app', app: w.free[0] };
  return null;
}

/** Lien vers l'appli. Si on ne peut ouvrir que sa recherche ou son accueil, on copie le titre. */
function appLink(film, app, cls, ...content) {
  const a = h('a' + cls, { href: `/ouvrir/${film.id}/${app.key}`, target: '_blank', rel: 'noopener' }, ...content);
  a.addEventListener('click', async () => {
    api('history', { film, key: app.key, name: app.name }).then((r) => { S.history = r.history; }, () => {});
    const l = a._link || (await api(`links/${film.id}?keys=${app.key}`).catch(() => ({})))[app.key];
    if (!l || l.exact) return;
    const copied = await navigator.clipboard.writeText(film.title).then(() => true, () => false);
    toast(l.mode === 'home' ? `${app.name} n'a pas de lien direct pour ce film. ${copied ? 'Le titre est copié : colle-le dans sa recherche.' : `Cherche « ${film.title} » dessus.`}` : `J'ouvre la recherche sur ${app.name}.`);
  });
  return a;
}
function playButton(film, w, big = true) {
  const b = best(w);
  const cls = '.btn.play' + (big ? '.big' : '');
  if (!b) return null;
  if (b.kind === 'file') return h('a' + cls, { href: '#/lecture/' + b.file.fid }, icon('play'), b.file.progress ? 'Reprendre sur le disque' : 'Lire depuis le disque');
  const k = known(b.app.key);
  const a = appLink(film, b.app, cls + '.svc', icon('play'), `Lire sur ${b.app.name}`);
  a.style.setProperty('--svc', k?.color || '#3A3A3F');
  a.style.setProperty('--svc-fg', k?.fg || '#fff');
  return a;
}

/* ---------- cartes et rangées ---------- */
function card(f, opts = {}) {
  const spot = h('span.badges');
  const line = h('span.sub', opts.sub || f.year || '');
  const el = h('a.card', { href: opts.href || '#/film/' + f.id },
    h('span.poster', f.poster ? h('img', { src: img(f.poster, 'poster'), alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(h('span.noposter', f.title)) }) : h('span.noposter', f.title),
      spot, h('span.seen', icon('check'), 'Vu'),
      opts.progress && h('span.bar', h('i', { vars: { '--w': Math.round(opts.progress * 100) + '%' } }))),
    h('span.name', f.title), line);
  const wrap = h('div.card-wrap', { 'data-film': f.id }, el);
  wrap.classList.toggle('vu', !!S.seen[f.id]);
  if (opts.badge) spot.append(opts.badge);
  else {
    wrap._id = f.id;
    wrap._paint = (w) => { fill(spot, badges(w)); if (opts.text) line.textContent = [f.year, whereText(w)].filter(Boolean).join(' · '); el.classList.toggle('none', !!opts.text && !best(w)); opts.onWhere?.(w, wrap); };
    if (where.has(f.id)) wrap._paint(where.get(f.id)); else seer.observe(wrap);
  }
  wrap.append(h('div.tools', f.id > 0 && seenButton(f),
    opts.remove ? h('button.round', { type: 'button', 'aria-label': `Retirer ${f.title}`, onclick: () => { opts.remove(); wrap.remove(); } }, icon('x')) : f.id > 0 && listButton(f)));
  return wrap;
}

/** « + » au survol d'une affiche : ajoute à Ma liste ; devient une coche quand le film y est. */
function listButton(f) {
  const b = h('button.round', { type: 'button', 'data-list': f.id, onclick: async () => {
    const on = !inList(f.id), before = S.list, mini = { id: f.id, title: f.title, year: f.year, poster: f.poster, backdrop: f.backdrop };
    S.list = on ? [mini, ...S.list] : S.list.filter((x) => x.id !== f.id);
    paintLists(b);
    try { S.list = (await api('list', { film: mini, on })).list; toast(on ? `« ${f.title} » est dans ta liste.` : `« ${f.title} » est retiré de ta liste.`); } catch (e) { S.list = before; paintLists(b); toast(e.message, 'bad'); }
  } });
  b._title = f.title;
  paintButton(b);
  return b;
}
/** Œil au survol : marque le film comme déjà vu (étiquette « Vu » et affiche assombrie), ou annule. */
function seenButton(f) {
  const b = h('button.round', { type: 'button', 'data-seen': f.id, onclick: async () => {
    const on = !S.seen[f.id], before = S.seen;
    S.seen = { ...S.seen, [f.id]: on ? Date.now() : undefined };
    paintSeen(f.id);
    try { S.seen = (await api('seen', { id: f.id, on })).seen; checkTrophies(); toast(on ? `« ${f.title} » est marqué comme vu.` : `« ${f.title} » n'est plus marqué comme vu.`); } catch (e) { S.seen = before; paintSeen(f.id); toast(e.message, 'bad'); }
  } }, icon('eye'));
  b._title = f.title;
  paintSeenButton(b);
  return b;
}
function paintSeenButton(b) {
  const on = !!S.seen[b.dataset.seen];
  b.classList.toggle('on', on);
  b.setAttribute('aria-label', `${on ? 'Marquer comme non vu' : 'Marquer comme vu'} : ${b._title}`);
  b.setAttribute('aria-pressed', String(on));
}
function paintSeen(id) {
  for (const w of page.querySelectorAll(`[data-film="${id}"]`)) w.classList.toggle('vu', !!S.seen[id]);
  for (const b of page.querySelectorAll(`[data-seen="${id}"]`)) paintSeenButton(b);
}
function paintButton(b) {
  const on = inList(Number(b.dataset.list));
  b.replaceChildren(icon(on ? 'check' : 'plus'));
  b.classList.toggle('on', on);
  b.setAttribute('aria-label', `${on ? 'Retirer de ma liste' : 'Ajouter à ma liste'} : ${b._title}`);
  b.setAttribute('aria-pressed', String(on));
}
/** Met à jour toutes les affiches du même film, et la rangée « Ma liste » de l'accueil. */
function paintLists(from) {
  for (const b of page.querySelectorAll(`[data-list="${from.dataset.list}"]`)) paintButton(b);
  const box = $('#home-top'), old = box?.querySelector('[data-row="liste"]');
  if (!box || old?.contains(from)) return;
  const fresh = listRow();
  if (old && fresh) old.replaceWith(fresh); else if (old) old.remove(); else if (fresh) box.append(fresh);
}
function listRow() {
  const r = row('Ma liste', S.list.slice(0, 30).map((f) => card(f)), '#/liste');
  if (r) r.dataset.row = 'liste';
  return r;
}
const grid = (cards) => h('div.grid', cards);

function row(title, cards, more) {
  if (!cards.length) return null;
  const track = h('div.track', cards);
  const go = (d) => track.scrollBy({ left: d * track.clientWidth * 0.85, behavior: 'smooth' });
  const prev = h('button.round', { type: 'button', 'aria-label': 'Précédents', onclick: () => go(-1) }, icon('left'));
  const next = h('button.round', { type: 'button', 'aria-label': 'Suivants', onclick: () => go(1) }, icon('right'));
  const sync = () => { prev.disabled = track.scrollLeft < 8; next.disabled = track.scrollLeft + track.clientWidth > track.scrollWidth - 8; };
  track.addEventListener('scroll', sync, { passive: true });
  new ResizeObserver(sync).observe(track);
  return h('section.row', h('header', h('h2', title), more && h('a.more', { href: more }, 'Tout voir'), h('span.arrows', prev, next)), track);
}
const skeleton = (n = 12) => h('div.grid.wait', { 'aria-label': 'Chargement' }, Array.from({ length: n }, () => h('div.card', h('span.poster'))));
const empty = (title, text, ...actions) => h('div.empty', h('h2', title), text && h('p', text), actions.length > 0 && h('div.actions', actions));
function failure(e, retry) {
  if (e.code === 'nokey' || e.code === 'auth') return empty('Le catalogue a besoin d\'une clé TMDB', e.message, h('a.btn', { href: '#/reglages' }, 'Ouvrir les réglages'));
  return empty('Impossible d\'afficher cette page', e.message, retry && h('button.btn', { type: 'button', onclick: retry }, 'Réessayer'));
}
const continuing = () => [
  ...S.library.filter((f) => f.progress).map((f) => ({ at: f.progress.at, f: f.film || { id: 0, title: f.title, year: f.year }, opts: {
    href: '#/lecture/' + f.fid, progress: f.progress.t / f.progress.d, sub: `Reste ${runtime(Math.ceil((f.progress.d - f.progress.t) / 60))}`,
    badge: h('span.badge.disk' + (f.online ? '' : '.off'), icon('disk')), remove: () => { f.progress = null; api('progress-remove', { fid: f.fid }).catch(() => {}); } } })),
  ...S.history.map((x) => ({ at: x.at, f: x, opts: { sub: `Lancé sur ${x.name}`, badge: h('span.badge', provLogo({ key: x.key, name: x.name || '?' })), remove: () => { S.history = S.history.filter((y) => y.id !== x.id); api('history-remove', { id: x.id }).catch(() => {}); } } })),
].sort((a, b) => b.at - a.at).map(({ f, opts }) => card(f, opts));

/* ---------- accueil ---------- */
async function home(my) {
  const rows = h('div.rows');
  const top = h('div', h('div.hero.wait'));
  const local = () => [
    row('Continuer', continuing()),
    row('Sur ton disque', uniqueFilms().slice(0, 30).map((f) => card(f)), '#/fichiers'),
    listRow(),
  ].filter(Boolean);
  const apps = h('nav.apps', { 'aria-label': 'Mes applis' }, S.config.services.map(known).filter(Boolean).map((k) => h('a', { href: '#/parcourir?service=' + k.key, 'aria-label': k.name, title: `Films sur ${k.name}`, vars: { '--bg': k.bg } }, h('img.' + k.key, { src: k.logo, alt: '' }))),
    S.library.length > 0 && h('a.disk-tile', { href: '#/fichiers' }, icon('disk'), 'Mon disque'));
  const first = h('div.rows', { id: 'home-top' }, local());
  const picks = h('div');
  fill(page, top, apps, first, picks, rows);
  forYouRow(my, picks);
  if (!mem.has('home')) rows.append(skeleton(8));
  let d;
  try { d = await remember('home', () => api('home')); } catch (e) {
    if (my === route) { fill(top); fill(rows, failure(e, () => render())); }
    return;
  }
  if (my !== route) return;
  for (const f of d.hero) where.set(f.id, f.where);
  fill(top, d.hero.length ? hero(d.hero) : '');
  fill(rows, ...[
    row('Nouveautés sur tes applis', d.fresh.map((f) => card(f)), '#/parcourir'),
    ...d.services.map((s) => row(`Populaire sur ${s.name}`, s.films.map((f) => card(f)), '#/parcourir?service=' + s.key)),
    row('Tendances de la semaine', d.trending.map((f) => card(f))),
  ].filter(Boolean));
}
const uniqueFilms = () => [...new Map([...S.library].sort((a, b) => b.addedAt - a.addedAt).filter((f) => f.film).map((f) => [f.film.id, f.film])).values()];

/** Film à la une : change toutes les 15 secondes, en fondu. Attend si on est sur les boutons, pour ne pas ouvrir le mauvais film. */
const HERO_EVERY = 15_000;
let heroAt = -1; // gardé en mémoire : en revenant sur l'accueil, on reprend là où on en était
function hero(films) {
  const el = h('section.hero', { 'aria-label': 'À la une' });
  const dots = films.map((x, n) => h('button', { type: 'button', 'aria-label': `Film ${n + 1} : ${x.title}`, onclick: () => show(n) }));
  if (films.length > 1) el.append(h('div.dots', dots));
  let timer, turn = 0, first = true;
  const back = (f) => h('img.back', { src: img(f.backdrop, 'hero'), alt: '' });
  const arm = (ms) => { clearTimeout(timer); if (films.length > 1) timer = setTimeout(tick, ms); };
  const tick = () => {
    if (!el.isConnected) return; // on a quitté l'accueil
    if (document.hidden || document.querySelector('dialog[open]') || el.querySelector('.actions:hover, .actions:focus-within')) return arm(1000);
    show((heroAt + 1) % films.length);
  };
  async function show(n) {
    const f = films[n], mine = ++turn, image = back(f);
    heroAt = n;
    arm(HERO_EVERY);
    dots.forEach((d, k) => { if (k === n) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    if (!first) await image.decode().catch(() => {}); // image prête avant le fondu : pas d'écran noir
    if (mine !== turn) return;
    const old = [...el.querySelectorAll('.back')];
    if (old.length) old.at(-1).after(image); else el.prepend(image);
    setTimeout(() => old.forEach((x) => x.remove()), 900);
    const body = h('div.hero-body', h('h1', f.title), h('p.meta', [f.year, f.vote ? `${String(f.vote).replace('.', ',')} / 10` : '', whereText(f.where)].filter(Boolean).join(' · ')), h('p.lead', f.overview),
      h('div.actions', playButton(f, f.where), h('a.btn.big', { href: '#/film/' + f.id }, 'Voir la fiche')));
    el.querySelector('.hero-body')?.remove();
    image.after(body);
    el.classList.toggle('fade', !first);
    first = false;
    new Image().src = img(films[(n + 1) % films.length].backdrop, 'hero');
  }
  show((heroAt < 0 ? Math.floor(Math.random() * films.length) : heroAt) % films.length);
  return el;
}

/* ---------- pour vous ---------- */
const enough = () => Object.values(S.seen).filter(Boolean).length + S.list.length >= 3;
const suggestion = (f) => card(f, { sub: [f.year, f.why].filter(Boolean).join(' · ') });
/** Rangée de l'accueil : la place est réservée pendant le calcul, pour que la page ne saute pas. */
async function forYouRow(my, box) {
  if (!enough()) return;
  if (!box.firstChild) box.append(h('section.row', h('header', h('h2', 'Pour vous')), h('div.track.wait', Array.from({ length: 10 }, () => h('div.card', h('span.poster'), h('span.name', '\u00a0'), h('span.sub', '\u00a0'))))));
  const r = await api('pour-vous').catch(() => null);
  if (my !== route) return;
  const films = (r?.films || []).filter((f) => f.on.length || f.disk).slice(0, 20);
  fill(box, films.length > 3 ? row('Pour vous', films.map(suggestion), '#/pour-vous') : '');
}

async function forYou(my, params) {
  const pick = params.get('service') || '';
  const nothing = () => fill(page, h('header.page-head', h('h1', 'Pour vous')), empty('J\'ai besoin de connaître tes goûts', 'Marque quelques films comme vus avec l\'œil au survol d\'une affiche, ou importe tes notes Letterboxd depuis ton profil.', h('a.btn.play', { href: '#/profil' }, 'Ouvrir mon profil'), h('a.btn', { href: '#/parcourir' }, 'Parcourir les films')));
  if (!enough()) return nothing();
  const slow = setTimeout(() => { if (my === route) fill(page, h('header.page-head', h('h1', 'Pour vous'), h('p.dim', 'Je compare tes films avec le catalogue. La première fois, ça prend une quinzaine de secondes.')), skeleton(14)); }, 250);
  let r;
  let provs = [];
  try { [r, provs] = await Promise.all([api('pour-vous'), remember('providers', () => api('providers'), 1e9).then((x) => x.providers, () => [])]); } finally { clearTimeout(slow); }
  if (my !== route) return;
  if (!r.ready) return nothing();
  const mine = S.config.services.map(known).filter(Boolean), picked = pick.split(',').filter((k) => mine.some((s) => s.key === k));
  const fits = (f) => pick === 'tout' || (picked.length ? f.on.some((k) => picked.includes(k)) : f.on.length > 0 || f.disk);
  const to = (keys) => '#/pour-vous' + (keys ? '?service=' + keys : '');
  const toggle = (key) => swap(to(mine.map((s) => s.key).filter((k) => (k === key) !== picked.includes(k)).join(',')), key);
  const chip = (key, text, on, act, logo) => h('button.chip', { type: 'button', 'data-key': key, 'aria-pressed': String(on), onclick: act }, logo && h('img', { src: logo, alt: '' }), text, on && logo && icon('check'));
  const films = r.films.filter(fits), box = grid(films.slice(0, 21).map(suggestion));
  const more = films.length > 21 && h('button.btn.more-films', { type: 'button', onclick: () => { box.append(...films.slice(21).map(suggestion)); more.remove(); } }, `Voir les ${films.length - 21} autres`);
  const { seen, rated } = r.basis;
  fill(page, h('header.page-head', h('h1', 'Pour vous'), h('p.dim', `Choisis d'après ${plural(seen, 'film')} ${seen > 1 ? 'vus' : 'vu'}${rated ? ` et ${plural(rated, 'note')}` : ''}`)),
    h('div.chips', { role: 'group', 'aria-label': 'Plateformes, plusieurs choix possibles' }, chip('', 'Mes applis', !pick, () => swap(to(''), '')), mine.map((s) => chip(s.key, s.name, picked.includes(s.key), () => toggle(s.key), img(provs.find((p) => p.key === s.key)?.logo, 'prov') || s.logo)), chip('tout', 'Tout le catalogue', pick === 'tout', () => swap(to('tout'), 'tout'))),
    films.length ? box : empty('Rien pour cette plateforme aujourd\'hui', 'Essaie avec toutes tes applis.', h('button.btn', { type: 'button', onclick: () => swap(to(''), '') }, 'Voir toutes mes applis')), more,
    h('div.rows', r.rows.map((x) => { const f = x.films.filter(fits); return f.length > 2 && row(x.title, f.map((y) => card(y))); })));
}

/* ---------- fiche film ---------- */
async function film(my, id) {
  fill(page, h('div.film.wait', h('div.hero.wait')));
  let f;
  try { f = await remember('film' + id, () => api('film/' + id), 120_000); } catch (e) { if (my === route) fill(page, failure(e, () => render())); return; }
  if (my !== route) return;
  document.title = `${f.title} · Nexus Films`;
  where.set(f.id, f.where);
  const mini = { id: f.id, title: f.title, year: f.year, poster: f.poster, backdrop: f.backdrop };
  const w = f.where, b = best(w);
  const main = playButton(mini, w);
  const hint = h('p.hint', b ? '' : w.other.length || w.pay.length ? 'Ce film n\'est ni sur tes applis, ni sur ton disque. Regarde ci-dessous où le trouver.' : 'Ce film n\'est disponible nulle part en streaming dans ton pays pour l\'instant.');
  const file = w.files.find((x) => x.online);

  const toggle = (on, icOn, icOff, tOn, tOff, act) => {
    const btn = h('button.btn.big', { type: 'button' });
    const paint = () => { fill(btn, icon(on ? icOn : icOff), on ? tOn : tOff); btn.setAttribute('aria-pressed', on); };
    btn.addEventListener('click', async () => { on = !on; paint(); try { await act(on); } catch (e) { on = !on; paint(); toast(e.message, 'bad'); } });
    paint();
    return btn;
  };
  const listBtn = toggle(inList(f.id), 'check', 'plus', 'Dans ma liste', 'Ma liste', async (on) => { S.list = (await api('list', { film: mini, on })).list; });
  const seenBtn = toggle(!!S.seen[f.id], 'check', 'eye', 'Vu', 'Marquer comme vu', async (on) => { S.seen = (await api('seen', { id: f.id, on })).seen; checkTrophies(); });

  const spots = h('div.spots');
  fill(page, h('article.film',
    h('section.hero.tall', f.backdrop && h('img.back', { src: img(f.backdrop, 'hero'), alt: '' }),
      h('div.hero-body',
        f.logo ? h('h1.has-logo', h('img', { src: img(f.logo, 'logo'), alt: f.title, onerror: (e) => e.target.replaceWith(f.title) })) : h('h1', f.title),
        h('p.meta', [f.year, runtime(f.runtime), f.vote ? `${String(f.vote).replace('.', ',')} / 10` : '', f.genres.slice(0, 3).join(', ')].filter(Boolean).join(' · ')),
        h('div.actions', main, b?.kind === 'app' && file && h('a.btn.big', { href: '#/lecture/' + file.fid }, icon('disk'), 'Lire depuis le disque'),
          f.trailer && h('button.btn.big', { type: 'button', onclick: () => trailer(f) }, icon('film'), 'Bande-annonce'), listBtn, seenBtn), hint)),
    h('div.cols',
      h('div', f.logo && h('p.eyebrow', f.title), f.tagline && h('p.tagline', f.tagline), h('p.lead', f.overview || 'Pas de résumé disponible.'),
        h('dl.facts', f.directors.length > 0 && [h('dt', 'Réalisation'), h('dd', f.directors.join(', '))], f.original && [h('dt', 'Titre original'), h('dd', f.original)])),
      h('section', h('h2', 'Où le regarder'), spots)),
    f.cast.length > 0 && row('Distribution', f.cast.map((c) => h('div.person', h('span.face', c.photo ? h('img', { src: img(c.photo, 'profile'), alt: '', loading: 'lazy' }) : c.name.slice(0, 1)), h('span.name', c.name), h('span.sub', c.role)))),
    row('Dans le même esprit', f.similar.map((s) => card(s)))));

  const paintSpots = (links = {}) => {
    const line = (p, status, cls) => {
      const l = links[p.key];
      const how = !l ? '' : l.exact ? 'Lien direct vers le film' : l.mode === 'home' ? 'Ouvre l\'appli' : 'Ouvre la recherche';
      const a = appLink(mini, p, '.btn', 'Ouvrir');
      a._link = l;
      return h('li' + cls, h('span.badge.l', provLogo(p)), h('span.txt', h('b', p.name), h('span', [status, how].filter(Boolean).join(' · '))),
        l && (!l.exact || l.saved) && known(p.key) && h('button.round', { type: 'button', title: l.saved ? 'Modifier le lien enregistré' : 'Ajouter le lien exact du film', 'aria-label': `Lien exact sur ${p.name}`, onclick: () => pasteLink(f, p, l) }, icon('link')), a);
    };
    const group = (list, status, cls = '') => list.map((p) => line(p, status, cls));
    const elsewhere = [...group(w.other, 'Abonnement'), ...group(w.pay, 'Location ou achat')];
    fill(spots, h('ul',
      group(w.mine, 'Dans tes applis', '.mine'),
      w.files.map((x) => h('li.mine', h('span.badge.l.disk' + (x.online ? '' : '.off'), icon('disk')), h('span.txt', h('b', x.online ? 'Sur ton disque' : 'Disque débranché'), h('span', { title: x.folder }, `${x.name} · ${size(x.size)}`)),
        h('button.round', { type: 'button', title: 'Ce n\'est pas ce film ?', 'aria-label': 'Corriger le film associé', onclick: () => identify(x) }, icon('refresh')),
        x.online && h('a.btn', { href: '#/lecture/' + x.fid }, x.progress ? 'Reprendre' : 'Lire'))),
      group(w.free, 'Gratuit')),
    elsewhere.length > 0 && h('details.else', { open: spots.querySelector('details')?.open ?? !b }, h('summary', `Disponible ailleurs (${elsewhere.length})`), h('ul', elsewhere)),
    !w.mine.length && !w.files.length && !w.free.length && !w.other.length && !w.pay.length && h('p.dim', 'Aucune plateforme trouvée. Si tu as le fichier, mets-le dans ton dossier de films : il apparaîtra ici.'),
    h('p.credit', 'Disponibilités : JustWatch'));
  };
  paintSpots();
  const keys = [...new Set([...w.mine, ...w.free, ...w.other, ...w.pay].map((p) => p.key))];
  if (keys.length) api(`links/${f.id}?keys=${keys}`).then((l) => {
    if (my !== route) return;
    paintSpots(l);
    if (b?.kind === 'app') { const x = l[b.app.key]; main._link = x; if (x) hint.textContent = x.exact ? `S'ouvre directement sur le film dans ${b.app.name}.` : x.mode === 'home' ? `${b.app.name} n'a pas de lien direct pour ce film : j'ouvre l'appli et je copie le titre.` : `Ouvre la recherche de ${b.app.name} avec le titre du film.`; }
  }, () => {});
}

function trailer(f) {
  const url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(f.trailer);
  dialog('Bande-annonce : ' + f.title, [h('iframe', { src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(f.trailer)}?autoplay=1&hl=fr`, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowFullscreen: true, title: 'Bande-annonce' }), h('p.dim', 'La vidéo ne se lance pas ? ', h('a', { href: url, target: '_blank', rel: 'noopener' }, 'Ouvre-la sur YouTube'), '.')], 'wide');
}

function pasteLink(f, p, l) {
  const input = h('input.field', { type: 'url', placeholder: 'https://…', 'aria-label': 'Lien du film', required: !l.saved });
  const save = async (url) => { try { await api(`links/${f.id}/${p.key}`, { url }); d.close(); toast(url ? 'Lien enregistré.' : 'Lien retiré.'); render(true); } catch (e) { toast(e.message, 'bad'); } };
  const d = dialog(`Lien exact sur ${p.name}`, h('form', { onsubmit: (e) => { e.preventDefault(); save(input.value); } },
    h('p', `Ouvre « ${f.title} » sur ${p.name}, copie l'adresse de la page et colle-la ici. La prochaine fois, le bouton Lire ira droit au film.`), input,
    h('div.actions', h('button.btn.play', { type: 'submit' }, 'Enregistrer'), l.saved && h('button.btn', { type: 'button', onclick: () => save('') }, 'Retirer le lien'))));
  input.focus();
}

/* ---------- recherche ---------- */
const wantsUsers = (params) => params.get('type') === 'utilisateurs' && S.config.profiles;
const searchUrl = (q, users) => '#/recherche?' + new URLSearchParams({ ...(q && { q }), ...(users && { type: 'utilisateurs' }) });

/** Choisit ce qu'on cherche : des films ou des utilisateurs. Absent tant que Nexus n'a pas de serveur pour les profils. */
function seekSwitch(q, users) {
  if (!S.config.profiles) return null;
  const n = h('span.n');
  if (q.length > 1) people(q).then((list) => { n.textContent = list.length >= 24 ? '24+' : list.length; }).catch(() => {});
  const go = (to) => { if (to === users) return; history.replaceState(history.state, '', searchUrl(q, to)); current = location.hash; scrollTo(0, 0); render(); };
  return h('div.search-for', { role: 'group', 'aria-label': 'Que veux-tu chercher ?' },
    h('button', { type: 'button', 'aria-pressed': String(!users), onclick: () => go(false) }, 'Films'),
    h('button', { type: 'button', 'aria-pressed': String(users), onclick: () => go(true) }, 'Utilisateurs', n));
}
async function searchUsers(my, q) {
  const show = (...body) => fill(page, h('div.results.users', h('header.page-head', h('h1', q ? `« ${q} »` : 'Trouver un utilisateur'), seekSwitch(q, true)), body));
  if (q.length < 2) { show(h('p.dim', 'Écris au moins 2 lettres de son pseudo ou de son nom dans la barre de recherche. Seules les personnes qui ont rendu leur profil visible apparaissent ici.')); setTimeout(() => { if (my === route) $('#q').focus({ preventScroll: true }); }); return; }
  if (!page.querySelector('.results.users')) show(h('p.dim', 'Je cherche…'));
  try {
    const list = await people(q);
    if (my === route) show(list.length ? h('div.members', list.map(memberCard)) : empty(`Aucun utilisateur pour « ${q} »`, 'Vérifie le pseudo, ou demande à cette personne si son profil est visible.'));
  } catch (e) { if (my === route) show(failure(e, () => render())); }
}
async function search(my, params) {
  const q = params.get('q') || '';
  if ($('#q') !== document.activeElement) $('#q').value = q;
  if (wantsUsers(params)) return searchUsers(my, q.trim());
  if (q.trim().length < 2 && S.config.profiles) { fill(page, h('div.results', h('header.page-head', h('h1', 'Rechercher un film'), seekSwitch(q, false)), h('p.dim', 'Écris un titre dans la barre de recherche.'))); return; }
  if (!page.querySelector('.results:not(.users)')) fill(page, h('div.results', S.config.profiles && h('header.page-head', h('h1', `« ${q} »`), seekSwitch(q, false)), skeleton()));
  let r, provs;
  try { [r, provs] = await Promise.all([remember('q:' + q.toLowerCase(), () => api('search?q=' + encodeURIComponent(q))), remember('providers', () => api('providers'), 1e9).catch(() => ({ providers: S.config.known }))]); } catch (e) { if (my === route) fill(page, h('div.results', failure(e, () => render()))); return; }
  if (my !== route) return;
  if (!r.films.length && !r.files.length) { fill(page, h('div.results', S.config.profiles && h('header.page-head', h('h1', `« ${q} »`), seekSwitch(q, false)), empty(`Aucun film pour « ${q} »`, 'Vérifie l\'orthographe, ou essaie avec le titre original.'))); return; }

  const filter = (r.filter ??= new Set()); // vide = tout ; sinon plateformes cochées, et/ou « disque »
  const topBox = h('div');
  const cards = [];
  const box = grid([]);
  const none = h('p.dim', { hidden: true }, 'Aucun de ces films n\'est sur les plateformes choisies.');
  const pass = (w) => !filter.size || (w && ((filter.has('applis') && w.mine.length > 0) || (filter.has('disque') && w.files.length > 0) || w.mine.some((p) => filter.has(p.key))));
  const apply = () => { let n = 0; for (const c of cards) { const ok = pass(where.get(c.id)) && !(c.first && !filter.size); c.el.hidden = !ok; if (ok) n++; } none.hidden = n > 0 || !filter.size; topBox.hidden = filter.size > 0; };
  const add = (films) => { for (const f of films) { const el = card(f, { text: true, onWhere: apply }); cards.push({ id: f.id, el }); box.append(el); } };
  add(r.films.slice(1));
  if (r.films[0]) { const f = r.films[0]; askWhere(f.id, (w) => { if (my === route) fill(topBox, topResult(f, w)); }); if (!topBox.firstChild) topBox.append(topResult(f, null)); }
  // Les filtres ont besoin de connaître la disponibilité de tous les résultats, même hors écran.
  const loadAll = () => { for (const c of cards) if (!where.has(c.id)) { seer.unobserve(c.el); askWhere(c.id, c.el._paint); } };
  const choose = (k) => {
    if (k === 'tout') filter.clear();
    else if (k === 'applis') { const on = filter.has(k); filter.clear(); if (!on) filter.add(k); } else { filter.delete('applis'); if (!filter.delete(k)) filter.add(k); }
    sync();
  };
  const sync = () => {
    for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.key === 'tout' ? !filter.size : filter.has(c.dataset.key)));
    if (!cards[0]?.first) { const f = r.films[0]; if (f) { const el = card(f, { text: true, onWhere: apply }); cards.unshift({ id: f.id, el, first: true }); box.prepend(el); } }
    loadAll(); apply();
  };
  const chips = h('div.chips', { role: 'group', 'aria-label': 'Filtrer par plateforme, plusieurs choix possibles' },
    [['tout', 'Tout'], ['applis', 'Mes applis'], ...S.config.services.map((k) => provs.providers.find((p) => p.key === k)).filter(Boolean).map((p) => [p.key, p.name]), S.library.length > 0 && ['disque', 'Mon disque']].filter(Boolean)
      .map(([k, t]) => h('button.chip', { type: 'button', 'data-key': k, 'aria-pressed': String(k === 'tout'), onclick: () => choose(k) }, t)));
  fill(page, h('div.results',
    h('header.page-head', h('h1', `« ${q} »`), seekSwitch(q, false), chips),
    r.offline && h('p.dim', 'Pas de connexion : je n\'affiche que les films de ton disque.'),
    topBox, r.files.length > 0 && h('section', h('h2', 'Fichiers sur ton disque'), h('ul.files', r.files.map(fileRow))), box, none));
  if (filter.size) sync();
  if (r.pages > (r.page || 1)) endless(my, box, r.pages, (p) => api(`search?q=${encodeURIComponent(q)}&page=${p}`), (more, p) => {
    const has = new Set(r.films.map((f) => f.id)), fresh = more.films.filter((f) => !has.has(f.id));
    r.films.push(...fresh); r.page = p; add(fresh); if (filter.size) loadAll(); apply();
  }, r.page || 1);
}
function topResult(f, w) {
  if (!w) return h('section.top.wait', h('div.top-body', h('h2', f.title)));
  const b = best(w);
  return h('section.top', f.backdrop && h('img.back', { src: img(f.backdrop, 'hero'), alt: '' }),
    h('a.poster', { href: '#/film/' + f.id, tabIndex: -1, 'aria-hidden': 'true' }, f.poster && h('img', { src: img(f.poster, 'poster'), alt: '' })),
    h('div.top-body', h('h2', h('a', { href: '#/film/' + f.id }, f.title)), h('p.meta', [f.year, f.vote ? `${String(f.vote).replace('.', ',')} / 10` : ''].filter(Boolean).join(' · ')),
      h('p.where', badges(w), h('span', b ? whereText(w) : `Pas sur tes applis. ${whereText(w)}`)),
      h('div.actions', playButton(f, w), h('a.btn.big', { href: '#/film/' + f.id }, 'Voir la fiche'))));
}

function endless(my, box, pages, load, add, from = 1) {
  let p = from, busy = false;
  const sentinel = h('div.sentinel');
  box.after(sentinel);
  const io = new IntersectionObserver(async ([e]) => {
    if (my !== route) return io.disconnect();
    if (!e.isIntersecting || busy) return;
    busy = true;
    try { add(await load(++p), p); } catch { p--; }
    busy = false;
    if (p >= pages) { io.disconnect(); sentinel.remove(); } else { io.unobserve(sentinel); io.observe(sentinel); }
  }, { rootMargin: '900px' });
  io.observe(sentinel);
}

/* ---------- catégories ---------- */
const genreArt = (g, alt = '') => h('img', { src: `/assets/genres/${g.slug}.svg`, alt });
/** Une ligne par genre : la tuile à thème, puis cinq films du moment. La tuile ouvre tout le catalogue du genre. */
async function categories(my, params) {
  const service = params.get('service') || '', to = (v) => '#/categories' + (v ? '?service=' + v : '');
  const mine = S.config.services.map(known).filter(Boolean), picked = service.split(',').filter((k) => mine.some((s) => s.key === k));
  const provs = await remember('providers', () => api('providers'), 1e9).then((x) => x.providers, () => []);
  if (my !== route) return;
  const toggle = (key) => swap(to(mine.map((s) => s.key).filter((k) => (k === key) !== picked.includes(k)).join(',')), key);
  const chip = (key, text, on, act, logo) => h('button.chip', { type: 'button', 'data-key': key, 'aria-pressed': String(on), onclick: act }, logo && h('img', { src: logo, alt: '' }), text, on && logo && icon('check'));
  const body = h('div.cats', Array.from({ length: 4 }, () => h('div.cat.wait', h('span.genre'), Array.from({ length: 5 }, () => h('span.poster')))));
  fill(page, h('header.page-head', h('h1', 'Catégories'), h('p.dim', 'Les films du moment, genre par genre')),
    h('div.chips', { role: 'group', 'aria-label': 'Plateformes, plusieurs choix possibles' }, chip('', 'Mes applis', !service, () => swap(to(''), '')), mine.map((s) => chip(s.key, s.name, picked.includes(s.key), () => toggle(s.key), img(provs.find((p) => p.key === s.key)?.logo, 'prov') || s.logo)), chip('tout', 'Tout le catalogue', service === 'tout', () => swap(to('tout'), 'tout'))), body);
  let r;
  try { r = await remember('c:' + service, () => api('categories?' + new URLSearchParams({ service }))); } catch (e) { if (my === route) fill(body, failure(e, () => render())); return; }
  if (my !== route) return;
  fill(body, r.rows.map((g) => h('section.cat', { 'aria-label': g.name },
    h('a.genre', { href: '#/parcourir?' + new URLSearchParams({ service: picked.length ? picked.join(',') : 'tout', genre: g.id }), 'aria-label': `${g.name}, voir tous les films` }, genreArt(g), h('span.name', 'Voir tous les films', icon('right'))),
    g.films.length ? g.films.map((f) => card(f)) : h('p.dim', 'Aucun film de ce genre sur cette plateforme en ce moment.'))));
}

/* ---------- parcourir ---------- */
const sentence = (a) => (a.length > 1 ? a.slice(0, -1).join(', ') + ' et ' + a.at(-1) : a[0] || '');
/** Change le filtre sans ajouter une étape au bouton Retour, et garde le focus sur la pastille. */
function swap(to, key) {
  history.replaceState(history.state, '', to);
  current = location.hash;
  render(true).then(() => page.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }));
}

async function browse(my, params) {
  const service = params.get('service') || '', genre = params.get('genre') || '', sort = params.get('sort') || 'popularity.desc';
  const to = (o) => '#/parcourir?' + new URLSearchParams(Object.entries({ service, genre, sort, ...o }).filter(([, v]) => v && v !== 'popularity.desc'));
  const body = h('div', skeleton(18));
  const pick = (label, value, options, key) => h('label.pick', h('span', label), h('select', { 'data-key': key, onchange: (e) => swap(to({ [key]: e.target.value }), key) }, options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))));
  let genres = { genres: [] }, provs = { providers: [] };
  try { [genres, provs] = await Promise.all([remember('genres', () => api('genres'), 1e9), remember('providers', () => api('providers'), 1e9)]); } catch (e) { if (my === route) fill(page, failure(e, () => render())); return; }
  if (my !== route) return;
  const mine = S.config.services.map((k) => provs.providers.find((p) => p.key === k)).filter(Boolean);
  const picked = service === 'tout' ? [] : service.split(',').filter(Boolean);
  const names = picked.map((k) => provs.providers.find((p) => p.key === k)?.name).filter(Boolean);
  // Les plateformes cochées s'additionnent : Netflix + Disney+ montre les films de l'une ou de l'autre.
  const toggle = (key) => { const next = picked.includes(key) ? picked.filter((k) => k !== key) : mine.map((p) => p.key).filter((k) => k === key || picked.includes(k)); swap(to({ service: next.join(',') }), key); };
  const chip = (key, text, on, act, logo) => h('button.chip', { type: 'button', 'data-key': key, 'aria-pressed': String(on), onclick: act }, logo && h('img', { src: img(logo, 'prov'), alt: '' }), text, on && logo && icon('check'));
  if (picked.some((k) => !mine.some((p) => p.key === k))) for (const k of picked) { const p = provs.providers.find((x) => x.key === k); if (p && !mine.includes(p)) mine.push(p); }
  const theme = genres.genres.find((g) => String(g.id) === genre), place = names.length ? `Films sur ${sentence(names)}` : service === 'tout' ? 'Tout le catalogue' : 'Sur tes applis';
  if (theme) document.title = theme.name + ' · Nexus Films';
  fill(page, h('header.page-head' + (theme ? '.themed' : ''), theme && genreArt(theme), theme ? h('div', h('h1', theme.name), h('p.dim', place)) : h('h1', place),
    h('div.picks', pick('Genre', genre, [['', 'Tous'], ...[...genres.genres].sort((a, b) => a.name.localeCompare(b.name, 'fr')).map((g) => [String(g.id), g.name])], 'genre'), pick('Trier par', sort, [['popularity.desc', 'Popularité'], ['vote_average.desc', 'Meilleures notes'], ['primary_release_date.desc', 'Plus récents']], 'sort'))),
  h('div.chips', { role: 'group', 'aria-label': 'Plateformes, plusieurs choix possibles' }, chip('', 'Mes applis', !service, () => swap(to({ service: '' }), '')), mine.map((p) => chip(p.key, p.name, picked.includes(p.key), () => toggle(p.key), p.logo)), chip('tout', 'Tout le catalogue', service === 'tout', () => swap(to({ service: 'tout' }), 'tout'))), body);
  const load = (p) => api('discover?' + new URLSearchParams({ service, genre, sort, page: p }));
  let r;
  try { r = await remember('b:' + location.hash, async () => { const first = await load(1); return { films: first.films, pages: first.pages, page: 1 }; }); } catch (e) { if (my === route) fill(body, failure(e, () => render())); return; }
  if (my !== route) return;
  if (!r.films.length) { fill(body, empty('Aucun film ici', S.config.services.length ? 'Essaie un autre genre.' : 'Coche tes applis dans les réglages.', !S.config.services.length && h('a.btn', { href: '#/reglages' }, 'Choisir mes applis'))); return; }
  const box = grid(r.films.map((f) => card(f)));
  fill(body, box);
  if (r.pages > r.page) endless(my, box, r.pages, load, (more, p) => { const has = new Set(r.films.map((f) => f.id)); const fresh = more.films.filter((f) => !has.has(f.id)); r.films.push(...fresh); r.page = p; box.append(...fresh.map((f) => card(f))); }, r.page);
}

/* ---------- fichiers du disque ---------- */
function fileRow(f) {
  return h('li', h('a.thumb', { href: f.online ? '#/lecture/' + f.fid : null, tabIndex: -1, 'aria-hidden': 'true' }, f.online && S.config.ffmpeg && h('img', { src: '/vignette/' + f.fid, alt: '', loading: 'lazy', onerror: (e) => e.target.remove() })),
    h('span.txt', h('b', f.title + (f.year ? ` (${f.year})` : '')), h('span', { title: f.folder }, `${f.name} · ${size(f.size)}${f.online ? '' : ' · disque débranché'}`)),
    !f.episode && h('button.btn', { type: 'button', onclick: () => identify(f) }, 'Choisir le film'), f.online && h('a.btn', { href: '#/lecture/' + f.fid }, icon('play'), f.progress ? 'Reprendre' : 'Lire'));
}
// La fenêtre Windows (Nexus Films.exe) ouvre le vrai sélecteur de dossier.
let folderChosen = null;
host?.addEventListener('message', (e) => {
  const [kind, ...rest] = String(e.data).split(':'), value = rest.join(':');
  if (kind === 'erreur') toast(value, 'bad');
  if (kind === 'etat') document.body.classList.toggle('maxi', value === 'agrandi');
  if (kind === 'dossier') { folderChosen?.(value); folderChosen = null; }
});
function askFolder() {
  if (host) return new Promise((done) => { folderChosen = done; host.postMessage('choisir-dossier'); });
  if (S.config.system === 'mac') return api('choose', { kind: 'folder' }).then((r) => r.path, (e) => { toast(e.message, 'bad'); });
  return Promise.resolve(prompt('Chemin du dossier de films, par exemple D:\\Films'));
}
async function pickFolder() {
  const path = await askFolder();
  if (!path) return;
  try {
    S.config = await api('config', { addFolder: path });
    toast('Dossier ajouté. Je cherche tes films.');
    await loadLibrary();
    render(true);
  } catch (e) { toast(e.message, 'bad'); }
}
function files() {
  const films = uniqueFilms(), loose = S.library.filter((f) => !f.film && !f.episode), eps = S.library.filter((f) => !f.film && f.episode);
  const add = () => h('button.btn', { type: 'button', onclick: pickFolder }, icon('folder'), 'Ajouter un dossier');
  if (!S.library.length) {
    fill(page, S.scanning ? h('div', h('header.page-head', h('h1', 'Je cherche tes films')), skeleton()) : empty('Pas encore de film sur tes disques', 'Crée un dossier « Films » à la racine d\'un disque (par exemple D:\\Films) et mets-y tes fichiers : je le trouve tout seul, même sur un disque externe. Tu peux aussi choisir un autre dossier.', add(), h('button.btn', { type: 'button', onclick: rescan }, icon('refresh'), 'Chercher à nouveau')));
    return;
  }
  fill(page, h('header.page-head', h('h1', 'Sur mon disque'), h('p.dim', S.scanning ? 'Je cherche tes films…' : `${plural(films.length, 'film')}, ${size(S.library.reduce((a, f) => a + f.size, 0))}`), h('div.actions', add(), h('button.btn', { type: 'button', onclick: rescan }, icon('refresh'), 'Actualiser'))),
    films.length > 0 && grid(films.sort((a, b) => a.title.localeCompare(b.title, 'fr')).map((f) => { const own = onDisk(f.id); const on = own.some((x) => x.online); return card(f, { badge: h('span.badge.disk' + (on ? '' : '.off'), { title: on ? 'Sur ton disque' : 'Disque débranché' }, icon('disk')), sub: on ? f.year : 'Disque débranché' }); })),
    loose.length > 0 && h('section', h('h2', 'À identifier'), h('p.dim', 'Je n\'ai pas reconnu ces fichiers. Tu peux les lire tels quels, ou choisir le film pour avoir l\'affiche.'), h('ul.files', loose.map(fileRow))),
    eps.length > 0 && h('section', h('h2', 'Épisodes de séries'), h('ul.files', eps.map(fileRow))));
}
async function rescan() { try { await api('scan', {}); S.scanning = true; toast('Je cherche tes films.'); } catch (e) { toast(e.message, 'bad'); } }

function identify(f) {
  const out = h('ul.choices');
  const input = h('input.field', { type: 'search', value: f.film?.title || f.title, 'aria-label': 'Titre du film' });
  const set = async (id) => { try { await api('match', { fid: f.fid, filmId: id }); d.close(); toast(id ? 'Film associé.' : 'Fichier laissé sans fiche.'); mem.clear(); where.clear(); await loadLibrary(); render(true); } catch (e) { toast(e.message, 'bad'); } };
  const go = async () => {
    try {
      const r = await api('search?q=' + encodeURIComponent(input.value));
      fill(out, ...r.films.slice(0, 8).map((x) => h('li', h('button', { type: 'button', onclick: () => set(x.id) }, x.poster ? h('img', { src: img(x.poster, 'prov'), alt: '' }) : h('span.ph'), h('span', h('b', x.title), h('span', x.year))))));
      if (!r.films.length) fill(out, h('li.dim', 'Aucun film trouvé avec ce titre.'));
    } catch (e) { toast(e.message, 'bad'); }
  };
  const d = dialog('Quel est ce film ?', h('form', { onsubmit: (e) => { e.preventDefault(); go(); } }, h('p.dim', f.name), h('div.inline', input, h('button.btn', { type: 'submit' }, 'Chercher')), out, h('button.btn.quiet', { type: 'button', onclick: () => set(null) }, 'Ce n\'est pas un film du catalogue')));
  input.select();
  go();
}

/* ---------- ma liste ---------- */
function list() {
  if (!S.list.length) return fill(page, empty('Ta liste est vide', 'Ajoute un film avec le bouton « Ma liste » de sa fiche. Tu verras ici sur quelle appli il se trouve.', h('a.btn', { href: '#/parcourir' }, 'Parcourir les films')));
  fill(page, h('header.page-head', h('h1', 'Ma liste'), h('p.dim', plural(S.list.length, 'film'))), grid(S.list.map((f) => card(f, { text: true, remove: () => { S.list = S.list.filter((x) => x.id !== f.id); api('list', { film: f, on: false }).catch(() => {}); } }))));
}

/* ---------- profil ---------- */
/** Le cercle : une photo proposée, sinon ma photo, sinon l'initiale de mon nom, sinon une silhouette. */
const avatarUrl = (a) => '/assets/profils/' + a, myPhoto = () => '/profil/photo.jpg?v=' + S.profile.photo;
function face() {
  const p = S.profile, plain = () => (p.name ? h('span', p.name[0].toUpperCase()) : icon('user')), src = p.avatar ? avatarUrl(p.avatar) : p.photo ? myPhoto() : '';
  return src ? h('img', { src, alt: '', onerror: (e) => e.target.replaceWith(plain()) }) : plain();
}
const bannerImg = () => { const b = S.profile.banner; return b ? h('img', { src: b.startsWith('perso:') ? '/profil/banniere.jpg?v=' + b.slice(6) : img(b, 'hero'), alt: '', vars: { '--y': (S.profile.bannerY ?? 50) + '%' }, onerror: (e) => e.target.remove() }) : null; };
/** Couleurs du tag : fond et texte, choisis pour rester lisibles. */
const TAGS = { blanc: ['#F5F5F7', '#101116', 'Blanc'], rouge: ['#E5333A', '#fff', 'Rouge'], orange: ['#FF9F43', '#1d1000', 'Orange'], vert: ['#3DDC84', '#04170c', 'Vert'], bleu: ['#4C8DFF', '#020d22', 'Bleu'], violet: ['#9B6BFF', '#0f0524', 'Violet'], rose: ['#FF7AB6', '#260313', 'Rose'] };
const tagPill = (text, color) => { const [bg, fg] = TAGS[color] || TAGS.blanc; return h('span.tag', { vars: { '--tag': bg, '--tag-fg': fg } }, text); };
function paintMe() { fill($('#me'), face()); $('#me').setAttribute('aria-label', S.profile.name ? `Profil de ${S.profile.name}` : 'Mon profil'); }

/** Tris du profil. Chaque tri part dans son sens habituel : A → Z, ou le plus récent d'abord. */
const byTitle = (a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true, ignorePunctuation: true, sensitivity: 'base' });
const released = (f) => f.date || f.year || '';
const SORTS = {
  date: (a, b) => (b.at || 0) - (a.at || 0) || byTitle(a, b),
  titre: byTitle,
  sortie: (a, b) => (released(b) > released(a)) - (released(b) < released(a)) || byTitle(a, b),
};
const pref = { get: () => { try { return JSON.parse(localStorage.getItem('tri')) || {}; } catch { return {}; } }, set: (v) => { try { localStorage.setItem('tri', JSON.stringify(v)); } catch { /* sans importance */ } } };
const day = (t) => new Date(t).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' });

async function profile(my, params) {
  const { films } = await api('vus');
  if (my !== route) return;
  const resume = continuing(), view = ['liste', 'reprise'].includes(params.get('vue')) ? params.get('vue') : 'vus';
  const tab = (key, text, n) => h('button.chip', { type: 'button', 'data-key': key, 'aria-pressed': String(view === key), onclick: () => swap('#/profil' + (key === 'vus' ? '' : '?vue=' + key), key) }, text, n > 0 && h('span.n', String(n)));
  const avatar = h('button.avatar', { type: 'button', 'aria-label': 'Changer la photo de profil', onclick: editProfile }, face(), h('span.cam', icon('edit')));
  const sort = { by: 'date', back: false, ...pref.get() };
  if (!SORTS[sort.by]) sort.by = 'date';
  const change = (o, key) => { pref.set({ ...sort, ...o }); swap(location.hash, key); };
  const ordered = (list) => { const out = [...list].sort(SORTS[sort.by]); return sort.back ? out.reverse() : out; };
  const cups = showcase(my), sorter = (view === 'vus' ? films : view === 'liste' ? S.list : []).length > 1 && h('div.sorter',
    h('label.pick', h('span', 'Trier par'), h('select', { 'data-key': 'tri', onchange: (e) => change({ by: e.target.value, back: false }, 'tri') },
      [['titre', 'Alphabet'], ['date', view === 'vus' ? 'Date de visionnage' : 'Date d\'ajout'], ['sortie', 'Date de sortie']].map(([v, t]) => h('option', { value: v, selected: v === sort.by }, t)))),
    h('button.round', { type: 'button', 'data-key': 'sens', 'aria-label': 'Inverser l\'ordre', title: 'Inverser l\'ordre', 'aria-pressed': String(sort.back), onclick: () => change({ back: !sort.back }, 'sens') }, icon('swap')));
  const lb = h('button.btn', { type: 'button', onclick: () => letterboxd() }, icon('down'), 'Importer de Letterboxd');
  fill(page,
    h('header.profile' + (S.profile.banner ? '.with-banner' : ''), S.profile.banner && h('div.banner', bannerImg()), h('div.who', avatar, h('div', h('div.name-line', h('h1', S.profile.name || 'Mon profil'), S.profile.tag && tagPill(S.profile.tag, S.profile.tagColor)), h('p.dim', `${plural(films.length, 'film')} ${films.length > 1 ? 'vus' : 'vu'} · ${S.list.length} dans ma liste`)),
      h('div.actions', h('button.btn', { type: 'button', onclick: editProfile }, icon('edit'), 'Modifier'), S.config.profiles && [shareButton(), h('a.btn', { href: searchUrl('', true) }, icon('search'), 'Trouver un utilisateur')], films.length > 0 && lb))),
    cups.shelf,
    h('div.chips', { role: 'group', 'aria-label': 'Contenu du profil' }, tab('vus', 'Films vus', films.length), tab('liste', 'Ma liste', S.list.length), tab('reprise', 'Reprendre', resume.length), cups.tab, sorter),
    view === 'vus' ? (films.length ? h('div.all-seen', grid(ordered(films).map((f) => card(f, sort.by === 'date' ? { sub: `Vu le ${day(f.at)}` } : {}))))
      : empty('Aucun film vu pour l\'instant', 'Survole une affiche et clique sur l\'œil pour dire que tu l\'as vu, ou reprends d\'un coup tous tes films notés sur Letterboxd.', lb))
    : view === 'liste' ? (S.list.length ? grid(ordered(S.list).map((f) => card(f, { text: true }))) : empty('Ta liste est vide', 'Survole une affiche et clique sur « + » pour garder un film de côté.', h('a.btn', { href: '#/parcourir' }, 'Parcourir les films')))
    : resume.length ? grid(resume) : empty('Rien à reprendre', 'Les films que tu lances depuis Nexus Films apparaîtront ici.'));
}

/** N'importe quelle image devient un petit carré centré, enregistré seulement sur ce PC. */
async function squarePhoto(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('Cette image n\'est pas lisible. Essaie un fichier JPG, PNG ou WebP.'); }
  const side = Math.min(bmp.width, bmp.height), c = Object.assign(document.createElement('canvas'), { width: 400, height: 400 }), g = c.getContext('2d');
  g.fillStyle = '#22242B'; g.fillRect(0, 0, 400, 400);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 400, 400);
  bmp.close();
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.92));
}
/** Bannière : l'image garde sa forme, on la réduit seulement si elle est très grande. */
async function widePhoto(file) {
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { throw new Error('Cette image n\'est pas lisible. Essaie un fichier JPG, PNG ou WebP.'); }
  const k = Math.min(1, 1920 / bmp.width, 2400 / bmp.height), c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) }), g = c.getContext('2d');
  g.fillStyle = '#22242B'; g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
}
const upload = (path, data) => api(path, null, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Nexus': '1' }, body: data });
/** Sur Mac, la fenêtre ne sait pas ouvrir le sélecteur de fichiers : c'est le serveur qui le fait. */
const macPicker = (accept, onfile) => h('button.hidden', { type: 'button', tabIndex: -1, onclick: async () => {
  try {
    const r = await api('choose', { kind: accept.startsWith('image') ? 'image' : 'letterboxd' });
    if (r.name) onfile(new File([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], r.name));
  } catch (e) { toast(e.message, 'bad'); }
} });
const filePicker = (accept, label, onfile) => S.config.system === 'mac' ? macPicker(accept, onfile) : h('input.hidden', { type: 'file', accept, 'aria-label': label, tabIndex: -1, onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onfile(f); } });

function editProfile() {
  const p = () => S.profile;
  let color = p().tagColor || 'blanc';
  const shown = h('div.preview'), choices = h('div.choose-face', { role: 'group', 'aria-label': 'Photos proposées par Nexus' });
  const attempt = async (act) => { try { S.profile = (await act()).profile; paintMe(); paint(); render(true); return true; } catch (e) { toast(e.message, 'bad'); return false; } };
  const button = (text, onclick, cls = '') => h('button.btn' + cls, { type: 'button', onclick }, text);

  // Nom et tag : l'aperçu suit la frappe, l'enregistrement se fait avec le bouton.
  const name = h('input.field', { value: p().name, maxLength: 40, placeholder: 'Ton nom', 'aria-label': 'Ton nom', autocomplete: 'off', oninput: () => look() });
  const tag = h('input.field', { value: p().tag || '', maxLength: 24, placeholder: 'Ton tag, par exemple « Fan de Nolan »', 'aria-label': 'Ton tag', autocomplete: 'off', oninput: () => look() });
  const colors = h('div.colors', { role: 'group', 'aria-label': 'Couleur du tag' }, Object.entries(TAGS).map(([k, [bg, , label]]) => h('button', { type: 'button', 'data-color': k, 'aria-label': label, vars: { '--tag': bg }, onclick: () => { color = k; look(); } })));
  const look = () => {
    fill(shown, h('div.banner', bannerImg()), h('div.who', h('span.avatar', face()), h('div.name-line', h('b', name.value.trim() || 'Mon profil'), tag.value.trim() && tagPill(tag.value.trim(), color))));
    for (const b of colors.children) b.setAttribute('aria-pressed', String(b.dataset.color === color));
  };

  // Photo
  const photo = filePicker('image/*', 'Photo de profil', (f) => attempt(async () => upload('photo', await squarePhoto(f))));
  const dropPhoto = button('Retirer', () => attempt(() => api('profile', p().avatar ? { avatar: '' } : { photo: false })), '.quiet');
  const label = (a) => { const t = a.replace(/^\d+-|\.jpg$/g, '').replace(/-/g, ' '); return t[0].toUpperCase() + t.slice(1); };
  const option = (value, src, text) => h('button', { type: 'button', 'data-face': value, 'aria-label': text, 'aria-pressed': String((p().avatar || '') === value), onclick: () => attempt(() => api('profile', { avatar: value })) }, h('img', { src, alt: '' }));

  // Bannière : mon image, ou celle d'un film vu ou de Ma liste
  const wide = filePicker('image/*', 'Bannière', (f) => attempt(async () => upload('banner', await widePhoto(f))));
  const dropBanner = button('Retirer', () => attempt(() => api('profile', { banner: '' })), '.quiet');
  const slider = h('input', { type: 'range', min: 0, max: 100, 'aria-label': 'Hauteur de l\'image dans la bannière', oninput: () => shown.querySelector('.banner img')?.style.setProperty('--y', slider.value + '%'), onchange: () => attempt(() => api('profile', { bannerY: Number(slider.value) })) });
  const frame = h('label.frame', h('span', 'Cadrage'), slider);
  const stills = h('div.stills'), find = h('input.field', { type: 'search', placeholder: 'Chercher dans tes films', 'aria-label': 'Chercher dans tes films', autocomplete: 'off', oninput: () => list() });
  const gallery = h('div.gallery', { hidden: true }, find, stills);
  let films = null;
  const plain = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const list = () => {
    const q = plain(find.value.trim()), hits = (films || []).filter((f) => plain(f.title).includes(q));
    fill(stills, hits.length ? hits.map((f) => h('button', { type: 'button', 'data-still': f.backdrop, 'aria-label': f.title, 'aria-pressed': String(p().banner === f.backdrop), onclick: () => attempt(() => api('profile', { banner: f.backdrop })) }, h('img', { src: img(f.backdrop, 'thumb'), alt: '', loading: 'lazy' }), h('span', f.title))) : h('p.dim', films?.length ? 'Aucun de tes films ne porte ce titre.' : 'Marque d\'abord des films comme vus, ou ajoute-les à ta liste.'));
  };
  const open = button('Image d\'un film', async () => {
    gallery.hidden = !gallery.hidden;
    open.setAttribute('aria-expanded', String(!gallery.hidden));
    if (gallery.hidden || films) return;
    try { films = [...new Map([...(await api('vus')).films, ...S.list].filter((f) => f.backdrop).map((f) => [f.id, f])).values()].sort(byTitle); } catch (e) { toast(e.message, 'bad'); }
    list();
  });
  open.setAttribute('aria-expanded', 'false');

  const paint = () => {
    const focus = choices.contains(document.activeElement) && document.activeElement.dataset.face;
    look();
    dropPhoto.hidden = p().avatar ? !!p().photo : !p().photo; // avec une photo proposée, on revient à la sienne en cliquant dessus
    fill(choices, p().photo > 0 && option('', myPhoto(), 'Ma photo'), S.avatars.map((a) => option(a, avatarUrl(a), label(a))));
    if (typeof focus === 'string') choices.querySelector(`[data-face="${CSS.escape(focus)}"]`)?.focus();
    dropBanner.hidden = frame.hidden = !p().banner;
    slider.value = p().bannerY ?? 50;
    for (const b of stills.querySelectorAll('button')) b.setAttribute('aria-pressed', String(p().banner === b.dataset.still));
  };
  paint();
  const d = dialog('Mon profil', h('form.edit-me', { onsubmit: async (e) => { e.preventDefault(); if (await attempt(() => api('profile', { name: name.value, tag: tag.value, tagColor: color }))) d.close(); } },
    shown,
    h('section', h('h3', 'Nom et tag'), name, tag, h('div.tag-line', colors, h('button.btn.play', { type: 'submit' }, 'Enregistrer'))),
    h('section', h('h3', 'Bannière'), h('div.actions', button('Choisir une image', () => wide.click()), open, dropBanner), wide, frame, gallery),
    h('section', h('h3', 'Photo'), h('div.actions', button('Choisir une photo', () => photo.click()), dropPhoto), photo, S.avatars.length > 0 && choices),
    h('p.dim', S.config.profiles ? 'Tes images restent sur ton ordinateur, sauf si tu rends ton profil visible.' : 'Tes images restent sur ton ordinateur.')), 'me-dlg');
}

/* ---------- profils visibles ---------- */
const people = (q) => remember('gens:' + q.toLowerCase(), async () => (await api('membres?q=' + encodeURIComponent(q))).membres, 30_000);
const memberName = (p) => p.name || '@' + p.pseudo;
function memberFace(p) {
  const plain = () => h('span', memberName(p).replace('@', '')[0].toUpperCase());
  const src = p.avatar ? avatarUrl(p.avatar) : p.photo ? `/membres/${p.pseudo}/photo.jpg?v=${p.photo}` : '';
  return src ? h('img', { src, alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(plain()) }) : plain();
}
const memberCard = (p) => h('a.member', { href: p.me ? '#/profil' : '#/membre/' + p.pseudo }, h('span.avatar', memberFace(p)),
  h('span.txt', h('span.name-line', h('b', memberName(p)), p.tag && tagPill(p.tag, p.tagColor)), h('span', ['@' + p.pseudo + (p.me ? ' (toi)' : ''), p.seen !== null && plural(p.seen, 'film vu', 'films vus'), p.trophies !== null && plural(p.trophies, 'trophée')].filter(Boolean).join(' · '))));

/** Bouton du profil : dit si je suis visible, et ouvre le réglage. */
function shareButton() {
  const text = h('span', 'Rendre visible'), b = h('button.btn', { type: 'button', onclick: async () => { try { share(await api('partage')); } catch (e) { toast(e.message, 'bad'); } } }, icon('user'), text);
  api('partage').then((s) => { if (s.pseudo) text.textContent = 'Visible : @' + s.pseudo + (s.problem ? ' (à vérifier)' : ''); if (s.problem) b.title = s.problem; }).catch(() => {});
  return b;
}
function share(s) {
  const pseudo = h('input.field', { value: s.pseudo || S.profile.name.normalize('NFD').replace(/[^\w]/g, '').toLowerCase().slice(0, 20), maxLength: 20, placeholder: 'par exemple nico_films', 'aria-label': 'Ton pseudo', autocomplete: 'off', spellcheck: false });
  const boxes = [['seen', 'Mes films vus'], ['list', 'Ma liste'], ['trophies', 'Mes trophées']].map(([k, t]) => [k, h('input', { type: 'checkbox', checked: s.shows[k] }), t]);
  const go = h('button.btn.play', { type: 'submit' }, s.pseudo ? 'Enregistrer' : 'Rendre mon profil visible');
  const act = async (data, done) => {
    go.disabled = true;
    try { await api('partage', data); d.close(); toast(done); render(true); } catch (e) { toast(e.message, 'bad'); }
    go.disabled = false;
  };
  const d = dialog(s.pseudo ? 'Mon profil visible' : 'Rendre mon profil visible', h('form.edit-me', { onsubmit: (e) => { e.preventDefault(); act({ pseudo: pseudo.value, shows: Object.fromEntries(boxes.map(([k, b]) => [k, b.checked])) }, 'Ton profil est visible.'); } },
    h('p', 'Toutes les personnes qui ont Nexus pourront le trouver avec ton pseudo ou ton nom, et le regarder.'),
    s.problem && h('p.warn', s.problem),
    h('section', h('h3', 'Pseudo'), pseudo, h('p.dim', '3 à 20 lettres sans accent, chiffres ou « _ ».')),
    h('section', h('h3', 'Ce que les autres voient'), h('div.shows', boxes.map(([, b, t]) => h('label', b, t))), h('p.dim', 'Ton nom, ton tag, ta photo et ta bannière sont toujours montrés. Tes notes, tes dates de visionnage et les fichiers de ton ordinateur ne sont jamais envoyés.')),
    h('div.actions', go, s.pseudo && h('button.btn', { type: 'button', onclick: () => act({ visible: false }, 'Ton profil est privé. Il est effacé du serveur.') }, 'Redevenir privé'))), 'me-dlg');
}

/** Le profil de quelqu'un d'autre : mêmes rubriques que le mien, sans rien pouvoir changer. */
async function member(my, name, params) {
  const p = await remember('membre:' + name, () => api('membre/' + encodeURIComponent(name)), 60_000);
  if (my !== route) return;
  if (p.me) { history.replaceState(history.state, '', '#/profil'); current = location.hash; return profile(my, params); }
  const cups = p.trophies && (await remember('coupes', () => api('trophees'), 60_000).catch(() => ({ trophies: [] }))).trophies;
  if (my !== route) return;
  const got = cups ? cups.filter((t) => p.trophies.includes(t.id)) : [], best = p.best.map((id) => got.find((t) => t.id === id)).filter(Boolean);
  const tabs = [p.seen && ['vus', 'Films vus', p.seen.length], p.list && ['liste', 'Sa liste', p.list.length], cups && ['trophees', 'Trophées', got.length]].filter(Boolean);
  const view = tabs.find(([k]) => k === params.get('vue'))?.[0] || tabs[0]?.[0], list = view === 'vus' ? p.seen : view === 'liste' ? p.list : [];
  const sort = { by: ['titre', 'sortie'].includes(params.get('tri')) ? params.get('tri') : 'recent', back: params.get('sens') === 'inverse' };
  const to = (o) => { const n = { vue: view, tri: sort.by, sens: sort.back ? 'inverse' : '', ...o }; return `#/membre/${p.pseudo}?` + new URLSearchParams(Object.entries(n).filter(([, v]) => v)); };
  const ordered = sort.by === 'recent' ? [...list] : [...list].sort(SORTS[sort.by]);
  if (sort.back) ordered.reverse();
  const both = p.seen ? p.seen.filter((f) => S.seen[f.id]).length : 0;
  const cover = p.ownBanner ? `/membres/${p.pseudo}/banniere.jpg?v=${p.ownBanner}` : p.banner ? img(p.banner, 'hero') : '';
  document.title = `${memberName(p)} · Nexus Films`;
  fill(page,
    h('header.profile' + (cover ? '.with-banner' : ''), cover && h('div.banner', h('img', { src: cover, alt: '', vars: { '--y': p.bannerY + '%' }, onerror: (e) => e.target.remove() })),
      h('div.who', h('span.avatar', memberFace(p)), h('div', h('div.name-line', h('h1', memberName(p)), p.tag && tagPill(p.tag, p.tagColor)), h('p.dim', ['@' + p.pseudo, both > 0 && plural(both, 'film vu en commun', 'films vus en commun')].filter(Boolean).join(' · '))))),
    best.length > 0 && h('section.shelf', { 'aria-label': 'Sa vitrine' }, h('header', h('h2', 'Sa vitrine')), h('div.spots3', best.map((t) => h('div.spot', cup(t), h('span', h('b', t.name), h('span', t.note), h('span.goal', t.text)))))),
    tabs.length > 0 && h('div.chips', { role: 'group', 'aria-label': 'Contenu du profil' }, tabs.map(([k, t, n]) => h('button.chip', { type: 'button', 'data-key': k, 'aria-pressed': String(view === k), onclick: () => swap(to({ vue: k }), k) }, t, n > 0 && h('span.n', String(n)))),
      list.length > 1 && h('div.sorter', h('label.pick', h('span', 'Trier par'), h('select', { 'data-key': 'tri', onchange: (e) => swap(to({ tri: e.target.value, sens: '' }), 'tri') }, [['titre', 'Alphabet'], ['recent', view === 'vus' ? 'Vus récemment' : 'Ajoutés récemment'], ['sortie', 'Date de sortie']].map(([v, t]) => h('option', { value: v, selected: v === sort.by }, t)))),
        h('button.round', { type: 'button', 'data-key': 'sens', 'aria-label': 'Inverser l\'ordre', title: 'Inverser l\'ordre', 'aria-pressed': String(sort.back), onclick: () => swap(to({ sens: sort.back ? '' : 'inverse' }), 'sens') }, icon('swap')))),
    !tabs.length ? empty('Rien à voir ici', 'Cette personne ne montre ni ses films, ni sa liste, ni ses trophées.')
      : view === 'trophees' ? (got.length ? h('div.cup-grid', got.map((t) => h('div.cup-tile.got', cup(t), h('span.about', h('b', t.name), h('span.note', t.note), h('span.goal', t.text))))) : empty('Aucun trophée pour l\'instant'))
      : ordered.length ? grid(ordered.map((f) => card(f))) : empty(view === 'vus' ? 'Aucun film vu pour l\'instant' : 'Sa liste est vide'));
}

/* ---------- trophées ---------- */
const GROUPS = [['films', 'Films vus'], ['genres', 'Catégories'], ['sagas', 'Sagas'], ['applis', 'Applis'], ['defis', 'Défis']];
const cup = (t, cls = '') => h('img.cup' + cls, { src: `/assets/trophees/${t.id}.webp`, alt: '', width: 480, height: 480, loading: 'lazy' });
const won = (t) => t.at !== null;
const exposed = () => S.profile.trophies || [];
const percent = (t) => (won(t) ? 100 : Math.min(99, Math.round(100 * t.value / t.goal)));
/** Où on en est : barre, « 7 / 20 films » et « 35 % ». */
const progress = (t) => [h('span.gauge', h('i', { vars: { '--w': percent(t) + '%' } })), h('span.nums', h('span', `${Math.min(t.value, t.goal)} / ${t.goal} ${t.unit}`), h('b', percent(t) + ' %'))];

/** Annonce les trophées gagnés depuis la dernière fois (après un film vu, un import, ou au démarrage). */
let cupTimer = null;
function checkTrophies(wait = 500) {
  clearTimeout(cupTimer);
  cupTimer = setTimeout(async () => {
    try {
      const { trophies, fresh, first } = await api('trophees?annoncer=1'), list = trophies.filter((t) => fresh.includes(t.id));
      const say = (t, title, text) => toast(h('a.won', { href: '#/trophees' }, cup(t), h('span', h('b', title), h('span', text))), 'cup', 7000);
      if (first && list.length) say(list.at(-1), `${plural(list.length, 'trophée')} déjà ${list.length > 1 ? 'gagnés' : 'gagné'}`, 'Regarde-les tous ici');
      else if (list.length > 3) say(list.at(-1), `${list.length} trophées débloqués`, list.map((t) => t.name).join(', '));
      else for (const t of list) say(t, 'Trophée débloqué', t.name);
    } catch { /* prochaine fois */ }
  }, wait);
}

/** Ce que la vitrine et la page des trophées partagent : la liste, le choix des 3 exposés et la fiche d'un trophée. */
function cabinet(paint) {
  const c = { list: [] };
  const expose = async (ids) => {
    try { S.profile = (await api('profile', { trophies: ids })).profile; paint(); return true; } catch (e) { toast(e.message, 'bad'); return false; }
  };
  const flip = (t) => {
    const ids = exposed();
    if (ids.includes(t.id)) return expose(ids.filter((id) => id !== t.id));
    if (ids.length >= 3) { toast('Ta vitrine a trois places. Retire d\'abord un trophée.', 'bad'); return false; }
    return expose([...ids, t.id]);
  };
  const choose = () => {
    const mine = c.list.filter(won), left = h('p.dim', { role: 'status' }), box = h('div.pick-cups');
    const look = () => {
      const n = exposed().length;
      box.classList.toggle('full', n === 3);
      left.textContent = n === 3 ? 'Ta vitrine est pleine. Clique sur un trophée exposé pour le retirer.' : `Clique sur un trophée pour l'exposer. ${plural(3 - n, 'place')} ${n < 2 ? 'libres' : 'libre'}.`;
      for (const b of box.children) b.setAttribute('aria-pressed', String(exposed().includes(b.dataset.cup)));
    };
    fill(box, mine.map((t) => h('button', { type: 'button', 'data-cup': t.id, onclick: async () => { if (await flip(t)) look(); } }, cup(t), h('span', t.name), h('span.mark', icon('check')))));
    look();
    dialog('Ma vitrine', [left, box], 'cups-dlg');
  };
  const detail = (t) => {
    const missing = (t.films || []).filter((f) => !S.seen[f.id]), rest = t.goal - t.value;
    const act = h('button.btn.play', { type: 'button', onclick: async () => { if (full()) { d.close(); choose(); } else if (await flip(t)) label(); } });
    const full = () => exposed().length >= 3 && !exposed().includes(t.id);
    const label = () => { act.textContent = full() ? 'Vitrine pleine : faire de la place' : exposed().includes(t.id) ? 'Retirer de ma vitrine' : 'Exposer dans ma vitrine'; };
    label();
    const d = dialog(t.name, [
      h('div.cup-top' + (won(t) ? '.got' : ''), cup(t), h('div', h('p', t.note), h('p.goal', t.text), h('div.meter', progress(t)),
        h('p.dim', won(t) ? `Obtenu le ${day(t.at)}` : `Encore ${rest} ${rest > 1 ? t.unit : t.unit.replace(/^(film|trophée|catégorie|décennie)s$/, '$1')}`),
        won(t) ? act : t.genre && h('a.btn', { href: `#/parcourir?service=tout&genre=${t.genre}` }, 'Trouver des films'))),
      missing.length > 0 && h('section', h('h3', won(t) ? 'Pas encore vus' : 'Il te reste à voir'), h('div.left-films', missing.map((f) => h('a', { href: '#/film/' + f.id, 'aria-label': f.title }, f.poster ? h('img', { src: img(f.poster, 'poster'), alt: '', loading: 'lazy' }) : h('b', f.title), h('span', f.year)))))], 'cup-dlg');
    d.addEventListener('click', (e) => { if (e.target.closest('a')) d.close(); });
  };
  return Object.assign(c, { choose, detail, load: async () => { const r = await api('trophees'); c.list = r.trophies; S.profile = r.profile; } });
}

/** La vitrine du profil : 3 trophées au plus, affichée dès que la progression est calculée. */
function showcase(my) {
  const shelf = h('section.shelf', { 'aria-label': 'Ma vitrine' }), count = h('span.n');
  const paint = () => {
    const got = c.list.filter(won), shown = exposed().map((id) => c.list.find((t) => t.id === id)).filter(Boolean);
    count.textContent = `${got.length}/${c.list.length}`;
    fill(shelf, h('header', h('h2', 'Ma vitrine'), h('div.actions', got.length > 0 && h('button.btn', { type: 'button', onclick: c.choose }, 'Choisir mes trophées'), h('a.btn', { href: '#/trophees' }, 'Voir tous les trophées'))),
      h('div.spots3', [0, 1, 2].map((i) => {
        const t = shown[i];
        return t ? h('button.spot', { type: 'button', onclick: () => c.detail(t) }, cup(t), h('span', h('b', t.name), h('span', t.note), h('span.goal', t.text)))
          : h('button.spot.free', { type: 'button', onclick: () => { if (got.length) c.choose(); else location.hash = '#/trophees'; } }, h('span.hole', icon('plus')), h('span', h('b', 'Place libre'), h('span', got.length ? 'Expose un de tes trophées' : 'Gagne un trophée pour l\'exposer')));
      })));
  };
  const c = cabinet(paint);
  fill(shelf, h('header', h('h2', 'Ma vitrine')), h('div.spots3', [0, 1, 2].map(() => h('div.spot'))));
  c.load().then(() => { if (my === route) paint(); }).catch(() => { if (my === route) shelf.remove(); });
  return { shelf, tab: h('a.chip', { href: '#/trophees' }, 'Trophées', count) };
}

/** Tous les trophées, gagnés ou non, avec ce qu'ils demandent et où on en est. */
async function trophyPage(my, params) {
  const view = ['gagnes', 'a-gagner'].includes(params.get('voir')) ? params.get('voir') : 'tous';
  const c = cabinet(() => {});
  fill(page, h('header.page-head', h('h1', 'Trophées')), h('p.wait', { role: 'status' }, 'Je compte tes trophées…'));
  await c.load();
  if (my !== route) return;
  const got = c.list.filter(won), rest = c.list.filter((t) => !won(t)), whole = Math.round(100 * got.length / c.list.length);
  const chip = (key, text, n) => h('button.chip', { type: 'button', 'data-key': key, 'aria-pressed': String(view === key), onclick: () => swap('#/trophees' + (key === 'tous' ? '' : '?voir=' + key), key) }, text, h('span.n', String(n)));
  const tile = (t) => h('button.cup-tile' + (won(t) ? '.got' : ''), { type: 'button', 'data-cup': t.id, onclick: () => c.detail(t) }, cup(t),
    h('span.about', h('b', t.name), h('span.note', t.note), h('span.goal', t.text), progress(t), won(t) && h('small', `Obtenu le ${day(t.at)}`)));
  const section = (title, list, n) => list.length > 0 && h('section', h('h2', title, h('span.n', n)), h('div.cup-grid', list.map(tile)));
  fill(page,
    h('header.page-head', h('h1', 'Trophées'), h('div.chips', { role: 'group', 'aria-label': 'Trophées à montrer' }, chip('tous', 'Tous', c.list.length), chip('gagnes', 'Gagnés', got.length), chip('a-gagner', 'À gagner', rest.length))),
    h('div.overall', h('span.gauge', h('i', { vars: { '--w': whole + '%' } })), h('span.nums', h('span', `${plural(got.length, 'trophée')} ${got.length > 1 ? 'gagnés' : 'gagné'} sur ${c.list.length}`), h('b', whole + ' %'))),
    h('div.cups', view === 'a-gagner' ? (rest.length ? section('Les plus avancés d\'abord', [...rest].sort((x, y) => percent(y) - percent(x)), String(rest.length)) : empty('Tu as tout gagné', 'Il ne reste plus un seul trophée à débloquer.'))
      : view === 'gagnes' && !got.length ? empty('Aucun trophée pour l\'instant', 'Marque des films comme vus : le premier trophée arrive au dixième.')
      : GROUPS.map(([key, title]) => { const mine = c.list.filter((t) => t.group === key); return section(title, view === 'gagnes' ? mine.filter(won) : mine, `${mine.filter(won).length}/${mine.length}`); })));
}

function letterboxd() {
  const out = h('div.lb-out', { role: 'status' });
  const choose = h('button.btn.play', { type: 'button', onclick: () => input.click() }, 'Choisir le fichier');
  const send = async (file, all) => {
    choose.disabled = true;
    fill(out, h('p', 'Je cherche tes films dans le catalogue. Avec une longue liste, ça peut prendre une minute.'));
    try {
      const r = await upload('letterboxd?' + new URLSearchParams({ nom: file.name, ...(all && { tout: 1 }) }), file);
      S.seen = r.seen; S.list = r.list; checkTrophies();
      fill(out, h('p', h('b', `${plural(r.added, 'film')} ${r.added > 1 ? 'ajoutés' : 'ajouté'} à tes films vus.`), r.already > 0 && ` ${r.already} y ${r.already > 1 ? 'étaient' : 'était'} déjà.`, r.dated > 0 && ` ${plural(r.dated, 'date')} de visionnage ${r.dated > 1 ? 'corrigées' : 'corrigée'}.`),
        r.wish > 0 && h('p', h('b', `${plural(r.listed, 'film')} de ta watchlist ${r.listed > 1 ? 'ajoutés' : 'ajouté'} à Ma liste.`), r.wishSeen > 0 && ` ${r.wishSeen} déjà ${r.wishSeen > 1 ? 'vus, laissés' : 'vu, laissé'} de côté.`),
        r.others > 0 && h('div', h('p.dim', `${plural(r.others, 'autre')} ${r.others > 1 ? 'films sont marqués' : 'film est marqué'} comme vus sur Letterboxd, mais sans note.`), h('button.btn', { type: 'button', onclick: () => send(file, true) }, 'Les ajouter aussi')),
        r.missing.length > 0 && h('details', h('summary', `${plural(r.missing.length, 'titre')} non ${r.missing.length > 1 ? 'reconnus' : 'reconnu'}`), h('ul', r.missing.map((m) => h('li', h('a', { href: '#/recherche?q=' + encodeURIComponent(m.title), onclick: () => d.close() }, m.title), m.year && ` (${m.year})`)))));
      render(true);
    } catch (e) { fill(out, h('p.warn', e.message)); }
    choose.disabled = false;
  };
  const input = filePicker('.zip,.csv', 'Export Letterboxd', (f) => send(f, false));
  const d = dialog('Importer de Letterboxd', h('div.lb', h('ol', h('li', 'Sur letterboxd.com, ouvre Settings, puis Data, puis « Export your data ».'), h('li', 'Choisis ici le fichier .zip téléchargé, sans l\'ouvrir.')), h('p.dim', 'Les films que tu as notés seront marqués comme vus, et ta watchlist ira dans Ma liste. Rien n\'est modifié sur Letterboxd, et rien n\'est ajouté en double.'), choose, input, out));
}

/* ---------- réglages ---------- */
const REGIONS = { BE: 'Belgique', FR: 'France', LU: 'Luxembourg', CH: 'Suisse', NL: 'Pays-Bas', DE: 'Allemagne', ES: 'Espagne', IT: 'Italie', GB: 'Royaume-Uni', CA: 'Canada', US: 'États-Unis' };

/** Premier lancement : prénom, applis et pays. Tout se change ensuite dans le profil et les réglages. */
function welcome() {
  const zone = REGIONS[S.config.country] ? S.config.country : 'BE';
  const name = h('input.field', { maxLength: 40, placeholder: 'Ton nom', 'aria-label': 'Ton nom', autocomplete: 'off' });
  const boxes = S.config.known.map((k) => h('label.app', h('input', { type: 'checkbox', value: k.key }), h('span.badge.l', h('img.svg', { src: k.logo, alt: '' })), h('span', k.name)));
  const country = h('select', Object.entries(REGIONS).map(([k, v]) => h('option', { value: k, selected: k === zone }, v)));
  const d = dialog('Bienvenue dans Nexus', h('form', { onsubmit: async (e) => {
    e.preventDefault();
    try {
      S.config = await api('config', { services: boxes.map((b) => b.querySelector('input')).filter((i) => i.checked).map((i) => i.value), region: country.value, welcomed: true });
      if (name.value.trim()) { S.profile = (await api('profile', { name: name.value.trim() })).profile; paintMe(); }
      mem.clear(); where.clear(); d.close(); render();
    } catch (err) { toast(err.message, 'bad'); }
  } }, h('p.dim', 'Nexus te dit sur quelle appli se trouve chaque film, et l\'ouvre pour toi.'), name,
    h('h3', 'Tes applis'), h('div.app-grid', boxes),
    h('label.pick', h('span', 'Ton pays'), country),
    h('button.btn.play', { type: 'submit' }, 'Commencer'), h('p.dim', 'Tu pourras tout changer plus tard dans les réglages.')), 'hello');
}
async function settings(my) {
  const save = async (data, ok) => { try { S.config = await api('config', data); mem.clear(); where.clear(); if (ok) toast(ok); return true; } catch (e) { toast(e.message, 'bad'); return false; } };
  S.config = await api('config');
  const { providers } = await remember('providers', () => api('providers'), 1e9).catch(() => ({ providers: [] }));
  if (my !== route) return;
  const flip = async (key, on) => { const s = S.config.services.filter((k) => k !== key); if (on) s.push(key); return save({ services: on ? sortKeys(s) : s }); };
  const order = [...S.config.known.map((k) => k.key), ...providers.map((p) => p.key)];
  const sortKeys = (s) => [...new Set(s)].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const box = (key, name, logo) => h('label.app', h('input', { type: 'checkbox', checked: S.config.services.includes(key), onchange: async (e) => { const el = e.target; if (!await flip(key, el.checked)) el.checked = !el.checked; } }), h('span.badge.l', logo), h('span', name));
  const rest = providers.filter((p) => !known(p.key) && !/ (amazon|apple tv) channel$/i.test(p.name));
  const key = h('input.field', { type: 'password', autocomplete: 'off', placeholder: 'Nouvelle clé TMDB', 'aria-label': 'Nouvelle clé TMDB' });
  fill(page, h('div.settings', h('h1', 'Réglages'),
    h('section', h('h2', 'Mes applis'), h('p.dim', 'Coche seulement celles auxquelles tu es abonné. Le bouton Lire les utilise en priorité, dans cet ordre.'),
      h('div.app-grid', S.config.known.map((k) => box(k.key, k.name, providers.find((p) => p.key === k.key)?.logo ? h('img', { src: img(providers.find((p) => p.key === k.key).logo, 'prov'), alt: '' }) : h('img.svg', { src: k.logo, alt: '' })))),
      rest.length > 0 && h('details', h('summary', 'Autres plateformes de ton pays'), h('div.app-grid', rest.map((p) => box(p.key, p.name, h('img', { src: img(p.logo, 'prov'), alt: '', loading: 'lazy' })))))),
    h('section', h('h2', 'Dossiers de films'), h('p.dim', 'Les dossiers « Films » à la racine d\'un disque, même externe, sont trouvés automatiquement. Les fichiers ne sont jamais modifiés.'),
      h('ul.files', S.config.folders.map((f) => h('li', h('span.badge.l.disk' + (f.online ? '' : '.off'), icon('disk')), h('span.txt', h('b', f.real || f.path), h('span', `${f.online ? plural(f.count, 'vidéo') : 'Disque débranché'}${f.auto ? ' · trouvé automatiquement' : ''}`)), !f.auto && h('button.btn', { type: 'button', onclick: async () => { if (await save({ removeFolder: f.path }, 'Dossier retiré. Tes fichiers sont toujours là.')) render(true); } }, 'Retirer')))),
      S.config.folders.length === 0 && h('p', 'Aucun dossier pour l\'instant.'),
      h('div.actions', h('button.btn', { type: 'button', onclick: pickFolder }, icon('folder'), 'Ajouter un dossier'), h('button.btn', { type: 'button', onclick: rescan }, icon('refresh'), 'Actualiser')),
      !S.config.ffmpeg && (S.config.system === 'mac' ? h('p.dim', 'Nexus lit les fichiers MP4 et MOV. Pour les autres, comme les MKV, il te propose de les ouvrir avec un autre lecteur, par exemple VLC.') : h('p.warn', 'ffmpeg est introuvable : seuls les fichiers MP4 et WebM classiques pourront être lus ici.'))),
    h('section', h('h2', 'Pays'), h('p.dim', 'Les catalogues changent d\'un pays à l\'autre.'), h('label.pick', h('span', 'Mon pays'), h('select', { onchange: async (e) => { if (await save({ region: e.target.value }, 'Pays modifié.')) render(true); } }, Object.entries(REGIONS).map(([k, v]) => h('option', { value: k, selected: k === S.config.region }, v))))),
    S.config.system !== 'mac' && h('section', h('h2', 'Raccourcis'), h('p.dim', 'Pour ouvrir Nexus depuis le Bureau ou le menu Démarrer.'), h('div.actions', [['bureau', 'Mettre sur le Bureau', 'Raccourci créé sur le Bureau.'], ['menu', 'Ajouter au menu Démarrer', 'Nexus est dans le menu Démarrer.']].map(([where, text, done]) => h('button.btn', { type: 'button', onclick: async () => { try { await api('shortcut', { where }); toast(done); } catch (e) { toast(e.message, 'bad'); } } }, icon('out'), text)))),
    h('section', h('h2', 'Catalogue'), h('p.dim', { perso: 'Connecté à TMDB avec ta clé.', nexus: 'Connecté à TMDB avec la clé de Nexus.', relais: 'Connecté à TMDB par le serveur de Nexus. Si le catalogue ne répond plus, tu peux mettre ta propre clé TMDB.' }[S.config.catalogue] || 'Il manque une clé TMDB. Elle est gratuite sur themoviedb.org, rubrique Paramètres puis API.'), h('details', { open: !S.config.catalogue }, h('summary', S.config.catalogue === 'relais' ? 'Mettre ma clé' : 'Changer la clé'), h('form.inline', { onsubmit: async (e) => { e.preventDefault(); if (await save({ tmdbKey: key.value }, 'Clé enregistrée.')) render(true); } }, key, h('button.btn', { type: 'submit' }, 'Enregistrer')))),
    h('p.credit', 'Ce produit utilise l\'API TMDB mais n\'est ni approuvé ni certifié par TMDB. Disponibilités fournies par JustWatch, liens directs par Wikidata.')));
}

/* ---------- navigation ---------- */
async function render(keepScroll) {
  const my = ++route, y = scrollY;
  const [path, query] = (location.hash.slice(1) || '/').split('?');
  const [name = '', id] = path.split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  document.title = 'Nexus Films';
  document.body.classList.toggle('playing', name === 'lecture');
  const tab = name || 'accueil';
  $('#back').hidden = !name;
  for (const a of document.querySelectorAll('[data-tab]')) { if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  if (name !== 'recherche' && $('#q') !== document.activeElement) $('#q').value = '';
  $('#q').placeholder = !S.config?.profiles ? 'Rechercher un film' : name === 'recherche' && wantsUsers(params) ? 'Rechercher un utilisateur' : 'Film ou utilisateur';
  $('#q').setAttribute('aria-label', $('#q').placeholder);
  stopPlayer?.(); stopPlayer = null;
  try {
    if (!name) await home(my);
    else if (name === 'film') await film(my, id);
    else if (name === 'recherche') await search(my, params);
    else if (name === 'parcourir') await browse(my, params);
    else if (name === 'fichiers') files();
    else if (name === 'liste') list();
    else if (name === 'pour-vous') await forYou(my, params);
    else if (name === 'categories') await categories(my, params);
    else if (name === 'profil') await profile(my, params);
    else if (name === 'trophees') await trophyPage(my, params);
    else if (name === 'membre' && S.config.profiles) await member(my, id, params);
    else if (name === 'reglages') await settings(my);
    else if (name === 'lecture') stopPlayer = openPlayer(page, id, { leave: leavePlayer });
    else location.hash = '#/';
  } catch (e) { if (my === route) fill(page, failure(e, () => render())); }
  if (keepScroll && my === route) scrollTo(0, y);
}
let stopPlayer = null, depth = 0;
const goBack = () => { if (depth > 0) history.back(); else location.hash = '#/'; };
function leavePlayer(filmId) { if (depth > 0) history.back(); else location.hash = filmId ? '#/film/' + filmId : '#/fichiers'; }
$('#back').addEventListener('click', goBack);
let current = location.hash;
history.scrollRestoration = 'manual';
history.replaceState({ i: 0 }, '');
addEventListener('scroll', () => { $('#nav').classList.toggle('solid', scrollY > 20); }, { passive: true });

/** Position de la page et de chaque rangée, pour retrouver sa place au retour. */
const rowKey = (t) => t.parentElement.querySelector('h2')?.textContent;
const snapshot = () => ({ y: scrollY, rows: [...page.querySelectorAll('.track')].filter((t) => t.scrollLeft).map((t) => [rowKey(t), t.scrollLeft]) });
function restore({ y, rows }) {
  for (const [k, x] of rows) for (const t of page.querySelectorAll('.track')) if (rowKey(t) === k) t.scrollLeft = x;
  scrollTo(0, y);
}
addEventListener('hashchange', async () => {
  scrolls.set(depth, snapshot());
  const wasPlaying = current.startsWith('#/lecture'), typing = document.activeElement === $('#q');
  current = location.hash;
  const known = history.state?.i; // une page déjà visitée garde son numéro
  depth = known ?? depth + 1;
  if (known === undefined) history.replaceState({ i: depth }, '');
  if (wasPlaying) { for (const k of mem.keys()) if (k.startsWith('film')) mem.delete(k); await loadLibrary(); await loadState(); }
  const place = known === undefined ? null : scrolls.get(depth);
  if (!place && !typing) scrollTo(0, 0);
  const mine = route + 1;
  await render();
  if (place && mine === route) requestAnimationFrame(() => restore(place));
  if (!typing) page.focus({ preventScroll: true });
});
addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); if (!document.querySelector('dialog[open]')) goBack(); } }); // bouton « précédent » de la souris
addEventListener('mousedown', (e) => { if (e.button === 3) e.preventDefault(); });

let typingTimer;
const goSearch = () => { const q = $('#q').value.trim(); if (q.length > 1) { const here = location.hash.startsWith('#/recherche'), to = searchUrl(q, here && wantsUsers(new URLSearchParams(location.hash.split('?')[1]))); if (here) { history.replaceState(history.state, '', to); current = location.hash; scrollTo(0, 0); render(); } else location.hash = to; } };
$('#q').addEventListener('input', () => { clearTimeout(typingTimer); typingTimer = setTimeout(goSearch, 280); });
$('#search').addEventListener('submit', (e) => { e.preventDefault(); clearTimeout(typingTimer); goSearch(); });
addEventListener('keydown', (e) => {
  if (document.body.classList.contains('playing') || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowLeft' && e.altKey) { e.preventDefault(); goBack(); return; }
  if ((e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) || (e.key === 'k' && e.ctrlKey)) { e.preventDefault(); $('#q').select(); }
});

/* ---------- démarrage ---------- */
document.addEventListener('click', (e) => { // Mac : les plateformes s'ouvrent dans le navigateur
  const a = e.target.closest?.('a[target=_blank]');
  if (!a || S.config?.system !== 'mac') return;
  e.preventDefault();
  api('open-url', { href: a.getAttribute('href') }).catch((x) => toast(x.message, 'bad'));
});
if (host) { document.body.classList.add('native'); $('#nav').append(windowButtons()); }
async function loadLibrary() { const r = await api('library'); S.library = r.files; S.scanning = r.scanning; }
async function loadState() { Object.assign(S, await api('state')); paintMe(); }
function live() {
  const es = new EventSource('/api/events');
  let t = null;
  es.addEventListener('library', () => {
    t ??= setTimeout(async () => {
      t = null;
      const before = JSON.stringify(S.library.map((f) => [f.fid, f.online, f.film?.id])), was = S.scanning;
      await loadLibrary().catch(() => {});
      const changed = before !== JSON.stringify(S.library.map((f) => [f.fid, f.online, f.film?.id]));
      if (!changed && was === S.scanning) return;
      if (changed) { where.clear(); for (const k of mem.keys()) if (k.startsWith('film')) mem.delete(k); }
      const h = location.hash;
      if (h.startsWith('#/fichiers') || (changed && (h === '' || h === '#/'))) render(true);
    }, 400);
  });
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) api('scan', { quiet: true }).catch(() => {}); });
try {
  [S.config] = await Promise.all([api('config'), loadLibrary(), loadState()]);
  live();
  render();
  checkTrophies(9000);
  if (S.config.welcome) welcome();
} catch (e) { fill(page, failure(e, () => location.reload())); }
