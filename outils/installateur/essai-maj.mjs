// Vérifie pour de vrai qu'un Nexus installé se met à jour tout seul et garde ses données. Il installe Nexus sur l'ordinateur :
// à lancer seulement sur ceux que GitHub prête (.github/workflows/publier.yml).     node outils/installateur/essai-maj.mjs <installateur ou zip>
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { announce } from './annoncer.mjs';

if (!process.env.GITHUB_ACTIONS) throw new Error('Seulement sur les ordinateurs de GitHub.');
const MAC = process.platform === 'darwin', NEW = '99.9', HERE = import.meta.dirname, WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'essai-maj-')), given = path.resolve(process.argv[2]);
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const until = async (what, test, seconds = 60) => { let last = ''; for (let i = 0; i < seconds * 4; i++) { const v = await Promise.resolve().then(test).catch((e) => { last = ` (${e.cause?.code || e.message || e.type})`; return null; }); if (v) return v; await wait(250); } throw new Error('Trop long : ' + what + last); };
const home = MAC ? '/Applications/Nexus Films.app' : path.join(process.env.LOCALAPPDATA, 'Programs/Nexus Films'), app = path.join(home, MAC ? 'Contents/Resources/app' : 'app');
const base = path.join(os.homedir(), 'Library/Application Support/Nexus Films'), data = MAC ? path.join(base, 'data') : path.join(home, 'data');
const installed = () => JSON.parse(fs.readFileSync(path.join(app, 'lib/version.json'), 'utf8')).version, first = JSON.parse(fs.readFileSync(path.join(HERE, '../../app/lib/version.json'), 'utf8')).version;
// Le résumé est aussi joint au passage, lisible sur GitHub sans ouvrir le journal.
const lines = [], note = (x) => { lines.push(String(x)); console.log(x); }, say = (...x) => note([new Date().toISOString().slice(11, 19), ...x].join(' '));
const sum = (kind) => console.log(`::${kind} title=Mise à jour ${MAC ? 'Mac' : 'Windows'}::${lines.join('\n').slice(-6000).replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}`);
process.on('uncaughtException', (e) => { note(e.stack); sum('error'); process.exit(1); });

// 1. L'installation, comme chez quelqu'un.
let update;
if (MAC) {
  execFileSync('/usr/bin/ditto', ['-x', '-k', given, WORK]); execFileSync('/usr/bin/ditto', [path.join(WORK, 'Nexus Films.app'), home]);
  // Le premier lancement télécharge Node.js et FFmpeg après une question à l'écran : on les pose à sa place.
  const script = fs.readFileSync(path.join(home, 'Contents/MacOS/nexus'), 'utf8'), pick = (k) => new RegExp(`^${k}="([^"]+)"`, 'm').exec(script)[1], arch = process.arch === 'arm64' ? 'arm64' : 'x64', engine = path.join(base, 'moteur');
  if (process.version !== pick('VERSION')) say('attention : Node', process.version, 'au lieu de', pick('VERSION'));
  fs.mkdirSync(path.join(engine, `ffmpeg-${pick('FFVERSION')}-${arch}`), { recursive: true }); fs.copyFileSync(process.execPath, path.join(engine, `node-${pick('VERSION')}-${arch}`)); fs.chmodSync(path.join(engine, `node-${pick('VERSION')}-${arch}`), 0o755);
  for (const f of ['ffmpeg', 'ffprobe']) fs.writeFileSync(path.join(engine, `ffmpeg-${pick('FFVERSION')}-${arch}`, f), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  // La version suivante : la même, avec un autre numéro.
  const v = path.join(WORK, 'suite'); fs.mkdirSync(v); execFileSync('/usr/bin/ditto', [path.join(WORK, 'Nexus Films.app'), path.join(v, 'Nexus Films.app')]);
  const f = path.join(v, 'Nexus Films.app/Contents/Resources/app/lib/version.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), version: NEW }));
  update = path.join(WORK, 'Nexus-Mac.zip'); execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', v, update]);
} else {
  execFileSync(given, ['/silencieux'], { stdio: 'inherit' });
  update = path.join(WORK, 'Mise-a-jour-Nexus-Windows.exe'); execFileSync(process.execPath, [path.join(HERE, 'fabriquer.mjs'), '--essai', NEW, update], { stdio: 'inherit' });
}
if (installed() !== first) throw new Error(`Installée : ${installed()}, attendue : ${first}`);
say('installé :', installed());

// 2. Des données, comme après quelques jours. La fausse clé ne sert qu'à éviter la question du premier lancement.
fs.mkdirSync(data, { recursive: true });
fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ tmdbKey: 'essai', welcomed: true, ouverture: 'non', autoFolders: false, services: ['netflix'], region: 'BE' }));
fs.writeFileSync(path.join(data, 'state.json'), JSON.stringify({ list: [603], seen: { 27205: 1735000000000 }, favorites: [27205], likes: [27205], profile: { name: 'Alex', photo: 0 } }));
fs.writeFileSync(path.join(data, 'profil.jpg'), Buffer.from('ffd8ffe0', 'hex'));

// 3. Une page de mises à jour sur cet ordinateur.
let announced = announce([update], NEW, ['Un essai']);
const site = http.createServer((q, r) => { say('demandé :', q.url); if (q.url === '/mise-a-jour.json') return r.end(JSON.stringify(announced)); fs.createReadStream(update).pipe(r); });
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const NEXUS_MAJ = `http://127.0.0.1:${site.address().port}`;

const open = () => (MAC ? execFileSync('/usr/bin/open', ['--env', 'NEXUS_MAJ=' + NEXUS_MAJ, home]) : spawn(path.join(home, 'Nexus Films.exe'), { env: { ...process.env, NEXUS_MAJ, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9444' }, detached: true, stdio: 'ignore' }).unref());
const windows = () => (MAC ? execFileSync('/bin/ps', ['-axo', 'pid=,command=']).toString().split('\n').filter((l) => /osascript.*fenetre\.js/.test(l)) : execFileSync('tasklist', ['/FI', 'IMAGENAME eq Nexus Films.exe', '/FO', 'CSV', '/NH']).toString().split('\n').filter((l) => l.startsWith('"Nexus Films'))).map((l) => /\d+/.exec(l)[0]);
const PORT = 4810, api = async (name, post) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/${name}`, post && { method: 'POST', headers: { 'X-Nexus': '1' }, body: '{}' }), j = await r.json(); if (!r.ok) throw Object.assign(new Error(j.error), { said: true }); return j; };

/** Windows : la vraie page, dans la vraie fenêtre. */
async function inPage(expression) {
  const page = (await (await fetch('http://127.0.0.1:9444/json')).json()).find((x) => x.type === 'page' && x.url.includes('localhost')), ws = new WebSocket(page.webSocketDebuggerUrl);
  try { return await new Promise((ok, no) => { ws.onerror = no; ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } })); ws.onmessage = (m) => ok(JSON.parse(m.data).result.result.value); setTimeout(no, 3000, new Error('page muette')); }); } finally { ws.close(); }
}

try {
  // GitHub fait tout tourner en administrateur, et le navigateur intégré ignore alors les variables : il lui faut ce réglage-ci.
  if (!MAC) for (const root of ['HKLM', 'HKCU']) execFileSync('reg', ['add', root + '\\SOFTWARE\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments', '/v', 'Nexus Films.exe', '/t', 'REG_SZ', '/d', '--remote-debugging-port=9444', '/f'], { stdio: 'ignore' });
  if (!MAC) { // fermé pendant qu'il démarre : il doit s'arrêter sans rien dire
    open(); const [early] = await until('une fenêtre', () => windows().length && windows()); await wait(150);
    execFileSync('taskkill', ['/PID', early]); await until('la fermeture au démarrage', () => !windows().length, 15); say('fermé pendant le démarrage : il s\'arrête');
    // Le navigateur intégré finit de se fermer après la fenêtre : l'adresse qui sert à regarder la page doit être libre.
    await until('la fin du navigateur intégré', () => fetch('http://127.0.0.1:9444/json').then(() => false, () => true), 30); await wait(1000);
  }
  open();
  const before = await until('le premier lancement', () => api('state')); say('ouvert, vus :', Object.keys(before.seen).length, 'fenêtre', windows().join());
  // Un fichier qui n'est pas celui annoncé est refusé.
  const right = announced.fichiers[path.basename(update)].sha256; announced.fichiers[path.basename(update)].sha256 = '0'.repeat(64);
  await until('l\'annonce', async () => (await api('maj')).nouvelle?.version === NEW);
  const no = await api('maj', true).then(() => 'accepté', (e) => e.message); if (!/abîmé/.test(no)) throw new Error('Fichier abîmé : ' + no); say('fichier abîmé refusé');
  announced.fichiers[path.basename(update)].sha256 = right;
  if ((await api('maj')).nouvelle?.version !== NEW) throw new Error('La nouvelle version n\'est pas proposée');
  await wait(1500); // la page a fini de s'enregistrer
  const kept = Object.fromEntries(['state.json', 'profil.jpg'].map((f) => [f, fs.readFileSync(path.join(data, f))])), old = windows();
  const shown = MAC ? null : await until('la proposition dans la page', () => inPage(`document.querySelector('.maj-dlg[open]')?.innerText`), 30).catch((e) => { say('ATTENTION, page illisible, bouton non essayé :', e.message); return null; });
  if (!shown) { await api('maj', true); say('téléchargée et vérifiée'); await api('maj-relancer', true); say('échange demandé'); }
  else {
    say('la page propose :', shown.replace(/\n+/g, ' | '));
    await inPage(`document.querySelector('.maj-dlg .play').click()`); say('cliqué sur « Mettre à jour »');
  }
  await until('l\'échange', () => installed() === NEW, 60); say('remplacé :', installed());
  await until('la réouverture', async () => { const w = windows(); return w.length === 1 && !old.includes(w[0]) && await api('config'); }, 60);
  const after = await api('maj'); if (after.installee !== NEW) throw new Error('Version ouverte : ' + after.installee);
  const state = await api('state'), same = ['seen', 'list', 'likes', 'favorites'].every((k) => JSON.stringify(state[k]) === JSON.stringify(before[k])) && state.profile.name === 'Alex';
  if (!same || !fs.readFileSync(path.join(data, 'profil.jpg')).equals(kept['profil.jpg'])) throw new Error('Les données ont changé');
  if (!MAC && !fs.existsSync(path.join(app, 'bin/ffmpeg.exe'))) throw new Error('Node.js ou FFmpeg a disparu');
  await wait(1500);
  const left = MAC ? fs.readdirSync('/Applications').filter((f) => f.startsWith('.nexus')) : ['ancien', 'nouveau'].filter((f) => fs.existsSync(path.join(home, f))); if (left.length) throw new Error('Restes : ' + left);
  if (!MAC) say('Windows affiche la version', execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\NexusFilms', '/v', 'DisplayVersion']).toString().trim().split(/\s+/).at(-1));
  say('RÉUSSI : rouvert en', after.installee, ', données gardées, rien ne traîne');
} catch (e) {
  for (const f of [path.join(os.tmpdir(), 'nexus-installation.txt'), path.join(base, 'moteur/journal.txt'), path.join(data, 'erreurs.txt')]) if (fs.existsSync(f)) note(`--- ${path.basename(f)}\n${fs.readFileSync(f, 'utf8').slice(-2500)}`);
  if (!MAC) note('page : ' + await inPage(`JSON.stringify({ adresse: location.href, fenetres: [...document.querySelectorAll('dialog')].map((d) => d.className + ' ' + d.open + ' ' + d.innerText.slice(0, 200)), texte: document.body.innerText.slice(0, 300) })`).catch((x) => x.cause?.code || x.message));
  note('fenêtres : ' + windows()); note(e.stack); process.exitCode = 1;
} finally { site.close(); for (const p of windows()) try { process.kill(Number(p)); } catch { /* déjà fermée */ } }
sum(process.exitCode ? 'error' : 'notice'); process.exit();
