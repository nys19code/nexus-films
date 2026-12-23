// Serveur de Nexus Films, à installer sur un VPS (voir LISEZ-MOI.md). Aucune dépendance, Node 18 ou plus récent.
//   /tmdb/…     catalogue : la clé TMDB reste ici
//   /profils/…  profils que leurs propriétaires ont choisi de rendre visibles
// Rien n'est noté sur les visites ni sur les recherches : les adresses restent en mémoire quelques minutes, pour la limite.
import http from 'node:http';
import zlib from 'node:zlib';
import { Refus, reglage } from './commun.mjs';
import { allowed, answer, cleValable } from './relais.mjs';
import { Profils } from './profils.mjs';

const PORT = reglage('PORT', 8787), HOST = process.env.HOST || '127.0.0.1';
const BURST = reglage('RESERVE', 1500);         // demandes d'un coup par personne (reprendre 300 films de Letterboxd en fait environ 1000)
const REFILL = reglage('PAR_MINUTE', 120) / 60; // puis demandes par minute
if (!cleValable) { console.error('TMDB_KEY est absente ou n\'a pas le bon format.'); process.exit(1); }
const profils = new Profils(process.env.DONNEES || './donnees');

/* ---------- limite par personne ---------- */
const people = new Map();
function address(req) {
  let ip = req.socket.remoteAddress || '';
  // Seul le serveur web de cette machine peut annoncer l'adresse du visiteur : il l'ajoute en dernier.
  if (/^(::ffff:)?127\.|^::1$/.test(ip) && req.headers['x-forwarded-for']) ip = req.headers['x-forwarded-for'].split(',').pop().trim();
  ip = ip.replace(/^::ffff:/, '');
  if (!ip.includes(':')) return ip;
  const [a, b = ''] = ip.split('::'), left = a.split(':').filter(Boolean), right = b.split(':').filter(Boolean); // IPv6 : un foyer = les 4 premiers groupes
  return [...left, ...(ip.includes('::') ? Array(Math.max(0, 8 - left.length - right.length)).fill('0') : []), ...right].slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':');
}
/** 0 si la demande passe, sinon le nombre de secondes à attendre. */
function wait(who, cost = 1) {
  const now = Date.now(), p = people.get(who) || { left: BURST, at: now };
  p.left = Math.min(BURST, p.left + ((now - p.at) / 1000) * REFILL); p.at = now;
  people.set(who, p);
  if (p.left < cost) return Math.ceil((cost - p.left) / REFILL);
  p.left -= cost;
  return 0;
}
setInterval(() => { const now = Date.now(); for (const [k, p] of people) if (p.left + ((now - p.at) / 1000) * REFILL >= BURST) people.delete(k); }, 60_000).unref();

/* ---------- demandes ---------- */
const SAFE = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" };
const say = (res, status, data, extra = {}) => { const b = JSON.stringify(data); res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(b), ...SAFE, ...extra }); res.end(b); };
async function bytes(req, max) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw new Refus(413, 'C\'est trop lourd.'); parts.push(c); }
  return Buffer.concat(parts);
}
const secret = (req) => { const m = /^Bearer ([\w-]{40,64})$/.exec(req.headers.authorization || ''); if (!m) throw new Refus(401, 'Il manque le code du profil.'); return m[1]; };

async function handle(req, res) {
  if (req.url === '/sante') return say(res, 200, { ok: true });
  const write = req.method === 'PUT' || req.method === 'DELETE', who = address(req);
  if (req.method !== 'GET' && !write) throw new Refus(405, 'Méthode refusée.');
  const after = wait(who, write ? 5 : 1);
  if (after) throw new Refus(429, 'Trop de demandes.', after);
  const url = req.url.length < 1500 && URL.canParse(req.url, 'http://x') ? new URL(req.url, 'http://x') : null;
  const [, space, name, what] = url?.pathname.split('/') || [];

  if (space === 'tmdb' && !write) {
    const want = allowed(url.pathname.slice(5), url.searchParams);
    if (!want) throw new Refus(403, 'Ce relais ne sert qu\'à Nexus Films.');
    const body = await answer(want), zip = /\bgzip\b/.test(req.headers['accept-encoding'] || ''), out = zip ? body : zlib.gunzipSync(body);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': out.length, ...SAFE, Vary: 'Accept-Encoding', ...(zip && { 'Content-Encoding': 'gzip' }) });
    return void res.end(out);
  }
  if (space === 'profils') {
    if (!name && !write) return say(res, 200, { profils: profils.search(url.searchParams.get('q') || '') });
    if (name && !what) {
      if (!write) return say(res, 200, await profils.read(name));
      if (req.method === 'DELETE') return say(res, 200, await profils.remove(name, secret(req)));
      const key = secret(req);
      let data; try { data = JSON.parse(await bytes(req, 3_000_000)); } catch (e) { throw e instanceof Refus ? e : new Refus(400, 'Demande illisible.'); }
      return say(res, 200, await profils.write(name, key, data, who));
    }
    if (name && (what === 'photo.jpg' || what === 'banniere.jpg')) {
      if (write) return say(res, 200, await profils.image(name, secret(req), what, req.method === 'DELETE' ? null : await bytes(req, what === 'photo.jpg' ? 600_000 : 3_000_000)));
      const b = await profils.picture(name, what);
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': b.length, ...SAFE });
      return void res.end(b);
    }
  }
  throw new Refus(404, 'Page inconnue.');
}

const server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 30_000, headersTimeout: 8_000, keepAliveTimeout: 65_000 }, (req, res) => {
  handle(req, res).catch((e) => {
    if (!(e instanceof Refus)) console.error('Erreur :', e.code || e.name); // jamais l'adresse demandée, la clé ou un pseudo
    if (res.headersSent) return res.destroy();
    say(res, e instanceof Refus ? e.status : 500, { erreur: e instanceof Refus ? e.message : 'Erreur du serveur.' }, { ...(e.after && { 'Retry-After': e.after }), ...(!req.complete && { Connection: 'close' }) });
  });
});
server.maxConnections = 1000;
await profils.load();
server.listen(PORT, HOST, () => console.log(`Serveur Nexus prêt sur ${HOST}:${server.address().port}, ${profils.size} profils`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 3000).unref(); });
