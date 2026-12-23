// Profils visibles : publie le mien sur le serveur de Nexus si je l'ai choisi, et va chercher ceux des autres.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';

const PSEUDO = /^[a-z0-9_]{3,20}$/, SHOWS = { seen: true, list: true, trophies: true };
const fail = (status, message) => Object.assign(new Error(message), { status });
const digest = (s) => crypto.createHash('sha256').update(s).digest('hex');
const poster = (v) => (typeof v === 'string' && /^\/[\w-]+\.(jpg|png)$/.test(v) ? v : null);
const word = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const count = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
/** Ce qui vient du serveur est relu avant d'arriver à l'écran, au cas où. */
const card = (p) => ({ pseudo: p.pseudo, name: word(p.name, 40), tag: word(p.tag, 24), tagColor: word(p.tagColor, 10), avatar: /^[\w-]+\.jpg$/.test(p.avatar) ? p.avatar : '', photo: count(p.photo) || 0 });
const films = (v) => (Array.isArray(v) ? v.filter((f) => Number.isInteger(f?.id) && f.id > 0).map((f) => ({ id: f.id, title: word(f.title, 200), year: word(f.year, 4), date: word(f.date, 10), poster: poster(f.poster) })) : null);
const ids = (v) => (Array.isArray(v) ? v.filter((x) => /^[a-z0-9-]{2,40}$/.test(x)) : null);

export class Membres {
  constructor({ server, store, state, photo, banner }) {
    Object.assign(this, { server, store, state, files: { 'photo.jpg': photo, 'banniere.jpg': banner } });
    this.timer = null; this.running = null; this.problem = '';
  }
  get mine() { return this.store.data; }
  status() { const { pseudo, shows, at } = this.mine; return { available: !!this.server, pseudo: pseudo || '', shows: { ...SHOWS, ...shows }, at: at || 0, problem: pseudo ? this.problem : '' }; }

  async #call(method, path, { body, key, type = 'application/json' } = {}) {
    if (!this.server) throw fail(503, 'Les profils des autres ne sont pas disponibles sur cette version de Nexus.');
    let res;
    try {
      res = await fetch(`${this.server}/profils${path}`, { method, body, redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'NexusFilms', ...(body && { 'Content-Type': type }), ...(key && { Authorization: 'Bearer ' + key }) } });
      if (res.ok) return /json/.test(res.headers.get('content-type')) ? await res.json() : Buffer.from(await res.arrayBuffer());
    } catch { throw fail(502, 'Le serveur de Nexus ne répond pas. Réessaie plus tard.'); }
    const said = (await res.json().catch(() => null))?.erreur;
    throw fail(res.status >= 500 ? 502 : res.status, res.status < 500 && said ? said : 'Le serveur de Nexus ne répond pas. Réessaie plus tard.');
  }

  /* ---------- les autres ---------- */
  async search(q) {
    const r = await this.#call('GET', '?q=' + encodeURIComponent(q.slice(0, 60)));
    return (r.profils || []).filter((p) => PSEUDO.test(p?.pseudo)).map((p) => ({ ...card(p), seen: count(p.seen), trophies: count(p.trophies), me: p.pseudo === this.mine.pseudo }));
  }
  async read(name) {
    if (!PSEUDO.test(name)) throw fail(404, 'Ce profil n\'existe pas.');
    const p = await this.#call('GET', '/' + name);
    return { ...card({ ...p, pseudo: name }), banner: poster(p.banner) || '', ownBanner: count(p.ownBanner) || 0, bannerY: Math.min(100, Math.max(0, Number(p.bannerY) || 0)), seen: films(p.seen), list: films(p.list), trophies: ids(p.trophies), best: ids(p.best)?.slice(0, 3) || [], me: name === this.mine.pseudo };
  }
  async picture(name, file) {
    if (!PSEUDO.test(name) || !Object.hasOwn(this.files, file)) throw fail(404, 'Pas d\'image.');
    const b = await this.#call('GET', `/${name}/${file}`);
    if (!Buffer.isBuffer(b) || b[0] !== 0xff || b[1] !== 0xd8) throw fail(404, 'Pas d\'image.');
    return b;
  }

  /* ---------- le mien ---------- */
  /** Exactement ce qui est publié : ni les notes, ni les dates de visionnage, ni les fichiers, ni les réglages. */
  #sheet() {
    const { profile: p, seen, list, films: known, trophies } = this.state.data, shows = { ...SHOWS, ...this.mine.shows };
    const slim = (f) => ({ id: f.id, title: f.title, year: f.year, date: f.date || known[f.id]?.date || '', poster: f.poster });
    return {
      name: p.name, tag: p.tag || '', tagColor: p.tagColor || '', avatar: p.avatar || '', banner: p.banner?.startsWith('/') ? p.banner : '', bannerY: p.bannerY ?? 50,
      seen: shows.seen ? Object.keys(seen).sort((a, b) => seen[b] - seen[a]).map((id) => known[id]).filter(Boolean).map(slim) : null, // dans l'ordre de visionnage, sans les jours
      list: shows.list ? list.map(slim) : null,
      trophies: shows.trophies ? Object.keys(trophies || {}) : null, best: shows.trophies ? p.trophies || [] : [],
    };
  }
  async #send(force) {
    const { pseudo, secret } = this.mine;
    if (!pseudo) return;
    const { profile: p } = this.state.data, sheet = JSON.stringify(this.#sheet()), sum = digest(sheet);
    if (force || this.mine.sent !== sum) { await this.#call('PUT', '/' + pseudo, { body: sheet, key: secret }); this.mine.sent = sum; }
    // Ma photo n'est envoyée que si c'est elle qu'on voit ; sinon elle est retirée du serveur.
    for (const [file, want] of [['photo.jpg', p.photo && !p.avatar ? String(p.photo) : ''], ['banniere.jpg', p.banner?.startsWith('perso:') ? p.banner : '']]) {
      const sent = (this.mine.images ||= {});
      if (!force && (sent[file] || '') === want) continue;
      const data = want && await fsp.readFile(this.files[file]).catch(() => null);
      if (data) await this.#call('PUT', `/${pseudo}/${file}`, { body: data, key: secret, type: 'image/jpeg' });
      else if (sent[file] || force) await this.#call('DELETE', `/${pseudo}/${file}`, { key: secret });
      sent[file] = want;
    }
    this.mine.at = Date.now(); this.store.save();
  }
  /** Envoie tout de suite un nouveau nom ou tag : le serveur peut les refuser. Une panne n'empêche pas de les garder ici. */
  async check() {
    if (!this.mine.pseudo || !this.server) return;
    try { await this.#queue(() => this.#send()); this.problem = ''; } catch (e) { if (e.status === 400) throw e; if (e.status === 409) throw fail(409, `${e.message} Choisis-en un autre.`); this.changed(60_000); }
  }
  /** Un seul envoi à la fois. */
  #queue(act) { const run = (this.running || Promise.resolve()).then(act, act); this.running = run.catch(() => {}); return run; }
  /** Appelé à chaque changement : l'envoi part quand ça se calme, et se refait plus tard s'il échoue. */
  changed(delay = 6000) {
    if (!this.mine.pseudo || !this.server) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.#queue(() => this.#send()).then(() => { this.problem = ''; }, (e) => {
      this.problem = e.message;
      if (e.status >= 500 || e.status === 429) this.changed(300_000);
    }), delay);
    this.timer.unref();
  }
  publish({ pseudo, shows }) {
    pseudo = String(pseudo || '').trim().replace(/^@/, '').toLowerCase();
    if (!PSEUDO.test(pseudo)) throw fail(400, 'Le pseudo doit avoir 3 à 20 lettres sans accent, chiffres ou « _ ».');
    return this.#queue(async () => {
      const old = { ...this.mine }, moved = old.pseudo && old.pseudo !== pseudo;
      Object.assign(this.mine, { pseudo, secret: old.secret || crypto.randomBytes(32).toString('base64url'), shows: Object.fromEntries(Object.keys(SHOWS).map((k) => [k, shows?.[k] !== false])), images: {} });
      try { await this.#send(true); } catch (e) { if (!moved && old.pseudo) Object.assign(this.mine, old); else { for (const k of Object.keys(this.mine)) delete this.mine[k]; Object.assign(this.mine, old); } throw e.status === 409 ? fail(409, `${e.message} Change-le avec « Modifier », puis réessaie.`) : e; }
      this.problem = '';
      if (moved) await this.#call('DELETE', '/' + old.pseudo, { key: old.secret }).catch(() => { this.problem = `L'ancien pseudo @${old.pseudo} n'a pas pu être retiré.`; });
      this.store.flush();
      return this.status();
    });
  }
  /** Redevient privé : tout est effacé du serveur. Si le serveur ne répond pas, on garde le code pour réessayer. */
  hide() {
    return this.#queue(async () => {
      const { pseudo, secret } = this.mine;
      if (pseudo) await this.#call('DELETE', '/' + pseudo, { key: secret }).catch((e) => { if (e.status !== 404) throw e; });
      clearTimeout(this.timer);
      Object.assign(this.mine, { pseudo: '', sent: '', images: {}, at: 0 }); this.problem = '';
      this.store.flush();
      return this.status();
    });
  }
}
