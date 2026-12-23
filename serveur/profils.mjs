// Profils visibles : un dossier par pseudo (fiche.json, cle.json, photo.jpg, banniere.jpg).
// Le propriétaire prouve que c'est le sien avec un code secret créé par son Nexus ; on n'en garde que l'empreinte.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Refus, reglage } from './commun.mjs';
import { refuse, sameName } from './censure.mjs';

export const PSEUDO = /^[a-z0-9_]{3,20}$/;
const MAX = reglage('PROFILS_MAX', 1000), PER_DAY = reglage('CREATIONS_PAR_JOUR', 5), FILMS_MAX = 6000;
const OWN_IMAGES = !/^(non|0)$/i.test(process.env.IMAGES_PERSO || ''); // « non » : seulement les photos proposées par Nexus et les images de films
const RESERVED = new Set(['admin', 'administrateur', 'nexus', 'nexus_films', 'nexusfilms', 'moderateur', 'support', 'netflix', 'disney', 'prime']);
const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const text = (v, max) => (typeof v === 'string' ? v.replace(/(?<!\p{Extended_Pictographic}\uFE0F?)\u200D|[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00AD]/gu, '').replace(/[\p{Cc}\u2028\u2029]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const picture = (v) => (typeof v === 'string' && /^\/[\w-]{5,60}\.(jpg|png)$/.test(v) ? v : null);
const words = (v, max) => (Array.isArray(v) ? [...new Set(v)].filter((x) => typeof x === 'string' && /^[a-z0-9-]{2,40}$/.test(x)).slice(0, max) : []);
const films = (v) => {
  if (!Array.isArray(v)) return null; // liste que la personne ne montre pas
  const seen = new Set(), out = [];
  for (const f of v) {
    if (!Number.isInteger(f?.id) || f.id < 1 || f.id > 1e9 || seen.has(f.id) || out.length >= FILMS_MAX) continue;
    seen.add(f.id);
    out.push({ id: f.id, title: text(f.title, 200), year: /^\d{4}$/.test(f.year) ? f.year : '', date: /^\d{4}-\d\d-\d\d$/.test(f.date) ? f.date : '', poster: picture(f.poster) });
  }
  return out;
};
/** Ne garde que les champs prévus, avec leur forme et leur longueur. */
const clean = (b) => ({
  name: text(b?.name, 40), tag: text(b?.tag, 24), tagColor: /^[a-z]{3,10}$/.test(b?.tagColor) ? b.tagColor : '',
  avatar: /^[\w-]{1,60}\.jpg$/.test(b?.avatar) ? b.avatar : '', banner: picture(b?.banner) || '', bannerY: Number.isFinite(b?.bannerY) ? Math.min(100, Math.max(0, Math.round(b.bannerY))) : 50,
  seen: films(b?.seen), list: films(b?.list), trophies: Array.isArray(b?.trophies) ? words(b.trophies, 300) : null, best: words(b?.best, 3),
});
const digest = (key) => crypto.createHash('sha256').update(key).digest('hex');

export class Profils {
  constructor(dir) { this.dir = path.resolve(dir); this.index = new Map(); this.created = new Map(); this.busy = new Map(); this.claims = new Map(); }
  get size() { return this.index.size; }
  #file(name, f = '') { return path.join(this.dir, name, f); }
  async #save(name, f, data) { const tmp = this.#file(name, `${f}.${crypto.randomUUID()}.tmp`); await fs.writeFile(tmp, data, { mode: 0o600 }); await fs.rename(tmp, this.#file(name, f)); }

  async load() {
    await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
    for (const d of await fs.readdir(this.dir, { withFileTypes: true })) {
      if (!d.isDirectory() || !PSEUDO.test(d.name)) continue;
      try { this.#remember(d.name, JSON.parse(await fs.readFile(this.#file(d.name, 'fiche.json'))), JSON.parse(await fs.readFile(this.#file(d.name, 'cle.json'))).empreinte); } catch { console.error('Un profil abîmé est ignoré.'); }
    }
  }
  #remember(name, f, hash) {
    const hidden = [name, f.name, f.tag].some(refuse); // la liste des mots a pu changer depuis
    this.index.set(name, { hash, hidden, same: sameName(f.name), find: [name, flat(f.name)], at: f.updated, card: { pseudo: name, name: f.name, tag: f.tag, tagColor: f.tagColor, avatar: f.avatar, photo: f.photo, seen: f.seen ? f.seen.length : null, trophies: f.trophies ? f.trophies.length : null } });
  }
  #known(name, owner = false) { const p = PSEUDO.test(name) && this.index.get(name); if (!p || (p.hidden && !owner)) throw new Refus(404, 'Ce profil n\'existe pas ou n\'est plus visible.'); return p; }
  #owner(name, key) {
    const p = this.#known(name, true);
    if (!crypto.timingSafeEqual(Buffer.from(p.hash, 'hex'), Buffer.from(digest(key), 'hex'))) throw new Refus(403, 'Ce pseudo est déjà pris.');
    return p;
  }
  /** Les changements d'un même profil passent l'un après l'autre. */
  #turn(name, act) {
    const run = (this.busy.get(name) || Promise.resolve()).then(act, act), end = run.catch(() => {}).then(() => { if (this.busy.get(name) === end) this.busy.delete(name); });
    this.busy.set(name, end);
    return run;
  }
  /** Un nom affiché n'appartient qu'à une personne, et ne peut pas être le pseudo de quelqu'un d'autre. */
  #taken(same, mine) { // mes autres profils ne comptent pas : quand je change de pseudo, l'ancien existe encore un instant
    if (this.claims.has(same) && this.claims.get(same) !== mine) return true;
    for (const [other, p] of this.index) if (p.hash !== mine && (p.same === same || sameName(other) === same)) return true;
    return false;
  }
  async #blocked(name) { return (await fs.readFile(path.join(this.dir, 'bloques.txt'), 'utf8').catch(() => '')).split(/\s+/).includes(name); }

  search(q) {
    const words = flat(String(q).slice(0, 60)).replace(/^@/, '').split(/\s+/).filter(Boolean);
    if (words.join('').length < 2) return [];
    const start = words.join(' ');
    return [...this.index.values()].filter((p) => !p.hidden && words.every((w) => p.find.some((t) => t.includes(w))))
      .sort((a, b) => b.find.some((t) => t.startsWith(start)) - a.find.some((t) => t.startsWith(start)) || b.at - a.at).slice(0, 24).map((p) => p.card);
  }
  async read(name, owner = false) {
    this.#known(name, owner);
    try { return { pseudo: name, ...JSON.parse(await fs.readFile(this.#file(name, 'fiche.json'))) }; } catch { this.index.delete(name); return this.#known(name); }
  }
  async picture(name, f) { this.#known(name); return fs.readFile(this.#file(name, f)).catch(() => { throw new Refus(404, 'Pas d\'image.'); }); }

  write(name, key, data, who) {
    if (!PSEUDO.test(name)) throw new Refus(400, 'Le pseudo doit avoir 3 à 20 lettres sans accent, chiffres ou « _ ».');
    return this.#turn(name, async () => {
      const old = this.index.get(name), now = Date.now();
      if (old) this.#owner(name, key);
      if (refuse(name)) throw new Refus(400, 'Ce pseudo n\'est pas accepté. Choisis-en un autre.');
      const f = clean(data);
      if (refuse(f.name)) throw new Refus(400, 'Ce nom n\'est pas accepté. Change-le pour que ton profil soit visible.');
      if (refuse(f.tag)) throw new Refus(400, 'Ce tag n\'est pas accepté. Change-le pour que ton profil soit visible.');
      if (RESERVED.has(name) || await this.#blocked(name)) throw new Refus(403, 'Ce pseudo n\'est pas disponible.');
      const same = sameName(f.name), fresh = same && same !== old?.same; // un nom déjà à moi n'est pas vérifié de nouveau
      if (fresh && this.#taken(same, digest(key))) throw new Refus(409, `Le nom « ${f.name} » est déjà pris.`);
      if (fresh) this.claims.set(same, digest(key)); // réservé pendant l'enregistrement, si deux personnes le demandent en même temps
      try { return await this.#store(name, key, f, old, now, who); } finally { if (fresh) this.claims.delete(same); }
    });
  }
  async #store(name, key, f, old, now, who) {
    if (!old) {
      if (this.size >= MAX) throw new Refus(507, 'Le serveur est complet pour l\'instant.');
      const recent = (this.created.get(who) || []).filter((t) => now - t < 86400_000);
      if (recent.length >= PER_DAY) throw new Refus(429, 'Trop de profils créés aujourd\'hui. Réessaie demain.', 3600);
      this.created.set(who, [...recent, now]);
      if (this.created.size > 5000) this.created.delete(this.created.keys().next().value);
      await fs.mkdir(this.#file(name), { recursive: true, mode: 0o700 });
      await this.#save(name, 'cle.json', JSON.stringify({ empreinte: digest(key), cree: now }));
    }
    const before = old ? await this.read(name, true).catch(() => ({})) : {};
    Object.assign(f, { photo: before.photo || 0, ownBanner: before.ownBanner || 0, updated: now });
    await this.#save(name, 'fiche.json', JSON.stringify(f));
    this.#remember(name, f, old?.hash || digest(key));
    return { ok: true };
  }
  image(name, key, f, data) {
    return this.#turn(name, async () => {
      const p = this.#owner(name, key);
      if (data && !OWN_IMAGES) return { ok: false };
      if (data && (data.length < 100 || data[0] !== 0xff || data[1] !== 0xd8 || data[2] !== 0xff)) throw new Refus(400, 'Cette image n\'est pas un JPEG.');
      if (data) await this.#save(name, f, data); else await fs.rm(this.#file(name, f), { force: true });
      const { pseudo, ...fiche } = await this.read(name, true);
      fiche[f === 'photo.jpg' ? 'photo' : 'ownBanner'] = data ? Date.now() : 0;
      await this.#save(name, 'fiche.json', JSON.stringify(fiche));
      this.#remember(name, fiche, p.hash);
      return { ok: true };
    });
  }
  remove(name, key) {
    return this.#turn(name, async () => {
      this.#owner(name, key);
      this.index.delete(name);
      await fs.rm(this.#file(name), { recursive: true, force: true });
      return { ok: true };
    });
  }
}
