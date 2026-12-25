// Mises à jour : la version installée est comparée à la dernière publiée sur GitHub. La nouvelle est téléchargée et vérifiée,
// puis prend la place de l'ancienne pendant que Nexus se ferme et se rouvre. Le dossier « data » n'est jamais touché.
// Rien n'est envoyé : on lit seulement un petit fichier posé à côté des installateurs (outils/installateur/annoncer.mjs).
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { MAC } from './systeme.js';

export const PAGE = 'https://github.com/nys19code/nexus-films/releases/latest';
const FILE = MAC ? 'Nexus-Mac.zip' : 'Mise-a-jour-Nexus-Windows.exe', MAX = 500 * 1048576, BOX = path.join(os.tmpdir(), 'nexus-films-maj');
const EXPECTED = path.join(BOX, 'attendue.json');
const local = /^http:\/\/127\.0\.0\.1:\d+$/.exec(process.env.NEXUS_MAJ || '')?.[0]; // les essais ont leur propre page, sur l'ordinateur lui-même
const run = promisify(execFile);

export const newer = (a, b) => { const [x, y] = [a, b].map((v) => v.split('.').map(Number)); for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
const fail = (message, status = 502) => Object.assign(new Error(message), { status, code: 'maj' });
const OFFLINE = 'GitHub ne répond pas. Vérifie ta connexion à Internet, puis réessaie.', BROKEN = 'Le fichier reçu est abîmé. Réessaie.';

/** root : le dossier « app ». tell(0 à 1) : avancement du téléchargement. */
export function updates(root, tell) {
  const { version: installed } = JSON.parse(fs.readFileSync(path.join(root, 'lib/version.json'), 'utf8')), home = path.dirname(root);
  const bundle = MAC ? /^(.+\.app)\/Contents\/Resources\/app$/.exec(root)?.[1] : null;
  // Une copie de travail du projet (sans ses programmes, donc pas installée) ne se remplace pas toute seule.
  const own = MAC ? !!bundle : fs.existsSync(path.join(root, 'bin/node.exe')) && fs.existsSync(path.join(home, 'Nexus Films.exe'));
  let found = null, ready = null, busy = null, stop = null, last;

  /** Au redémarrage : la version attendue est-elle bien là ? Dit une seule fois. */
  async function outcome() {
    if (last === undefined) {
      const wanted = await fsp.readFile(EXPECTED, 'utf8').then((s) => JSON.parse(s).version, () => null);
      last = wanted ? { version: wanted, ok: wanted === installed } : null;
      await fsp.rm(EXPECTED, { force: true }).catch(() => {});
      if (last?.ok) fsp.rm(BOX, { recursive: true, force: true }).catch(() => {});
    }
    const said = last; last = null;
    return said;
  }

  async function check() {
    const base = { installee: installed, page: PAGE, installable: own, resultat: await outcome() };
    if (!own) return { ...base, nouvelle: null };
    let d;
    try {
      const r = await fetch(local ? local + '/mise-a-jour.json' : PAGE + '/download/mise-a-jour.json', { cache: 'no-store', signal: AbortSignal.timeout(12_000) });
      if (!r.ok) throw new Error(`GitHub répond ${r.status}`);
      d = await r.json();
    } catch (e) { return { ...base, nouvelle: null, erreur: OFFLINE, detail: e.message }; }
    const f = d.fichiers?.[FILE];
    if (!/^\d+(\.\d+){1,3}$/.test(d.version) || !/^[0-9a-f]{64}$/.test(f?.sha256) || !(f.taille > 0 && f.taille < MAX)) return { ...base, nouvelle: null, erreur: OFFLINE, detail: 'annonce illisible' };
    found = newer(d.version, installed) ? { version: d.version, size: f.taille, sha256: f.sha256, url: `${local ?? `https://github.com/nys19code/nexus-films/releases/download/v${d.version}`}/${FILE}` } : null;
    return { ...base, nouvelle: found && { version: found.version, taille: found.size, nouveautes: (Array.isArray(d.nouveautes) ? d.nouveautes : []).slice(0, 8).map((x) => String(x).slice(0, 200)) } };
  }

  /** Ne garde le fichier que s'il est exactement celui qui est annoncé. */
  async function download(c, signal) {
    await fsp.rm(BOX, { recursive: true, force: true }); await fsp.mkdir(BOX, { recursive: true });
    const to = path.join(BOX, FILE), silence = new AbortController(), hash = createHash('sha256');
    let n = 0, guard; const awake = () => { clearTimeout(guard); guard = setTimeout(() => silence.abort(), 30_000); };
    awake();
    const out = await fsp.open(to, 'w');
    try {
      const r = await fetch(c.url, { cache: 'no-store', signal: AbortSignal.any([signal, silence.signal]) });
      if (!r.ok || !r.body) throw fail(OFFLINE);
      for await (const b of r.body) { awake(); n += b.length; if (n > c.size) throw fail(BROKEN); hash.update(b); await out.writeFile(b); tell(n / c.size); }
      if (n !== c.size || hash.digest('hex') !== c.sha256) throw fail(BROKEN);
      return to;
    } catch (e) {
      await out.close(); await fsp.rm(to, { force: true }).catch(() => {});
      throw signal.aborted ? fail('Mise à jour annulée.', 409) : e.code === 'maj' ? e : e.code === 'ENOSPC' ? fail('Il n\'y a plus assez de place sur le disque.') : fail(OFFLINE);
    } finally { clearTimeout(guard); await out.close().catch(() => {}); }
  }

  /** Mac : la nouvelle application est sortie et contrôlée à côté de l'ancienne. Il ne restera qu'à échanger les deux. */
  async function unpack(zip, c) {
    const place = path.dirname(bundle);
    if (/\/AppTranslocation\/|^\/Volumes\//.test(bundle)) throw fail('Glisse d\'abord Nexus dans ton dossier Applications, puis réessaie.', 409);
    await fsp.access(place, fs.constants.W_OK).catch(() => { throw fail('Ce Mac ne laisse pas Nexus se remplacer ici. Télécharge la nouvelle version, puis glisse-la à la place de l\'ancienne.', 403); });
    const work = await fsp.mkdtemp(path.join(place, '.nexus-maj-')), fresh = path.join(work, 'Nexus Films.app');
    try {
      await run('/usr/bin/ditto', ['-x', '-k', '--noqtn', zip, work]);
      const v = JSON.parse(await fsp.readFile(path.join(fresh, 'Contents/Resources/app/lib/version.json'), 'utf8')).version;
      if (v !== c.version) throw new Error(`version ${v}`);
      await fsp.access(path.join(fresh, 'Contents/MacOS/nexus'), fs.constants.X_OK);
      return { work, fresh };
    } catch { await fsp.rm(work, { recursive: true, force: true }).catch(() => {}); throw fail(BROKEN); }
  }

  async function install() {
    if (!own) throw fail('Cette copie de travail ne se met pas à jour toute seule.', 409);
    if (!found) { const r = await check(); if (!found) throw fail(r.erreur || 'Nexus est déjà à jour.', 409); }
    if (ready?.version === found.version) return { version: ready.version };
    const c = found; stop = new AbortController();
    const file = await download(c, stop.signal);
    ready = { version: c.version, file, ...(MAC ? await unpack(file, c) : {}) };
    return { version: c.version };
  }

  /** Lance l'échange. Il attend que Nexus soit fermé, puis le rouvre, même si quelque chose a raté : l'ancienne version reste alors en place. */
  async function restart() {
    if (!ready) throw fail('La mise à jour n\'est pas prête.', 409);
    await fsp.writeFile(EXPECTED, JSON.stringify({ version: ready.version }));
    const env = { ...process.env }; delete env.NEXUS_DATA; delete env.PORT; // réglages de ce lancement-ci
    const go = (f, args) => spawn(f, args, { detached: true, stdio: 'ignore', cwd: os.tmpdir(), env }).unref();
    if (!MAC) go(ready.file, ['/silencieux', '/relancer', `/dossier=${home}`]); // c'est lui qui ferme la fenêtre
    else {
      go('/bin/bash', ['-c', `n=0; while { kill -0 "$1" || kill -0 "$2"; } 2>/dev/null && [ $n -lt 100 ]; do sleep .2; n=$((n+1)); done
if mv "$3" "$4/ancien.app"; then mv "$4/Nexus Films.app" "$3" || mv "$4/ancien.app" "$3"; fi
[ -d "$3" ] || exit 1
/usr/bin/xattr -dr com.apple.quarantine "$3" 2>/dev/null; /usr/bin/touch "$3"; /usr/bin/open "$3"; rm -rf "$4"`, 'nexus', String(process.ppid), String(process.pid), bundle, ready.work]);
      setTimeout(() => { try { process.kill(process.ppid); } catch { /* déjà fermée */ } }, 400);
    }
    return { ok: true };
  }
  return { check, install: () => (busy ??= install().finally(() => { busy = null; })), cancel: () => { stop?.abort(); return { ok: true }; }, restart };
}
