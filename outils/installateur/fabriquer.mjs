// Fabrique « Installer Nexus.exe », à donner à d'autres personnes.
// node outils/installateur/fabriquer.mjs        (à lancer depuis n'importe où)
// Seuls les fichiers de l'application sont pris : jamais le dossier « data ». La clé TMDB y est ajoutée à part.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(ROOT, 'Pour mes amis'), WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-paquet-')), STAGE = path.join(WORK, 'a-livrer');
const CSC = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const csc = (out, ...args) => execFileSync(CSC, ['/nologo', '/platform:x64', '/optimize+', '/codepage:65001', '/out:' + out, ...args], { cwd: HERE, stdio: 'inherit' });
const copy = (from, to) => { fs.mkdirSync(path.dirname(path.join(STAGE, to)), { recursive: true }); fs.cpSync(from, path.join(STAGE, to), { recursive: true }); };

try {
  for (const f of ['server.js', 'lib', 'public']) copy(path.join(ROOT, 'app', f), 'app/' + f);
  for (const f of fs.readdirSync(path.join(ROOT, 'app/windows')).filter((x) => /\.(dll|ico)$/.test(x))) copy(path.join(ROOT, 'app/windows', f), 'app/windows/' + f);
  copy(process.execPath, 'app/bin/node.exe');
  const ff = fs.realpathSync(execFileSync('where', ['ffmpeg.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0]), box = path.dirname(ff);
  for (const f of ['ffmpeg.exe', 'ffprobe.exe']) copy(path.join(box, f), 'app/bin/' + f);
  for (const f of ['LICENSE', 'README.txt']) copy(path.join(box, '..', f), `Licences/FFmpeg - ${f.replace('LICENSE', 'licence.txt').replace('README.txt', 'version et code source.txt')}`);
  fs.writeFileSync(path.join(STAGE, 'Licences/Composants.txt'), `Nexus Films utilise ces programmes, livrés sans modification :

Node.js ${process.version} - licence MIT et licences associées
  https://github.com/nodejs/node/blob/${process.version}/LICENSE
FFmpeg - licence GPL version 3 (texte complet dans ce dossier)
  Code source : voir « FFmpeg - version et code source.txt »
Microsoft Edge WebView2 SDK - licence Microsoft (type BSD)
  https://www.nuget.org/packages/Microsoft.Web.WebView2

Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.
Disponibilités fournies par JustWatch, liens directs par Wikidata.
`.replace(/\n/g, '\r\n'));
  // Avec un serveur Nexus (« serveur » dans data/config.json), la clé TMDB n'est pas livrée : seule l'adresse du serveur l'est.
  const { tmdbKey, serveur } = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/config.json'), 'utf8'));
  fs.writeFileSync(path.join(STAGE, 'app/defaut.json'), JSON.stringify(serveur ? { serveur } : { tmdbKey }));
  console.log(serveur ? `Sans clé TMDB, avec le serveur ${serveur}` : 'Avec la clé TMDB : à donner seulement à des amis');

  const refs = ['/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:Microsoft.CSharp.dll'];
  const win = path.join(ROOT, 'app/windows');
  csc(path.join(STAGE, 'Nexus Films.exe'), '/target:winexe', '/win32icon:' + path.join(win, 'icone.ico'), ...refs, ...['Core', 'WinForms'].map((n) => '/r:' + path.join(win, `Microsoft.Web.WebView2.${n}.dll`)), path.join(win, 'NexusFilms.cs'));
  csc(path.join(WORK, 'Paquet.exe'), '/target:exe', 'Paquet.cs', 'Commun.cs');
  csc(path.join(WORK, 'vide.exe'), '/target:winexe', '/win32icon:' + path.join(ROOT, 'app/windows/icone.ico'), '/win32manifest:Installateur.manifest', '/resource:' + path.join(ROOT, 'app/public/assets/icone.png') + ',logo.png', ...refs, 'Installateur.cs', 'Commun.cs');
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync(path.join(WORK, 'Paquet.exe'), [STAGE, path.join(WORK, 'vide.exe'), path.join(OUT, 'Installer Nexus.exe')], { stdio: 'inherit' });
} finally { fs.rmSync(WORK, { recursive: true, force: true }); }
