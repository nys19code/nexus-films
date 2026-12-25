// Fabrique « Installer Nexus.exe », et « Mettre à jour Nexus.exe » pour ceux qui ont déjà Nexus.
// node outils/installateur/fabriquer.mjs        (à lancer depuis n'importe où)
// Le numéro de version et les nouveautés viennent de app/lib/version.json.
// node outils/installateur/fabriquer.mjs --essai 9.9 <fichier.exe>   seulement une mise à jour, avec un autre numéro (outils/installateur/essai-maj.mjs)
// Seuls les fichiers de l'application sont pris : jamais le dossier « data », ni la clé TMDB. Chacun met la sienne au premier lancement.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '..', '..');
const OUT = path.join(ROOT, 'Pour mes amis'), WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'nexus-paquet-')), STAGE = path.join(WORK, 'a-livrer'), UPDATE = path.join(WORK, 'mise-a-jour');
const CSC = path.join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const csc = (out, ...args) => execFileSync(CSC, ['/nologo', '/platform:x64', '/optimize+', '/codepage:65001', '/out:' + out, ...args], { cwd: HERE, stdio: 'inherit' });
const [essai, faux, sortie] = process.argv.slice(2); if (essai && (essai !== '--essai' || !/^[\d.]+$/.test(faux) || !sortie)) throw new Error('Demande illisible');
const info = JSON.parse(fs.readFileSync(path.join(ROOT, 'app/lib/version.json'), 'utf8')), version = faux || info.version;
const copy = (from, to) => { fs.mkdirSync(path.dirname(path.join(STAGE, to)), { recursive: true }); fs.cpSync(from, path.join(STAGE, to), { recursive: true }); };

try {
  for (const f of ['server.js', 'lib', 'public']) copy(path.join(ROOT, 'app', f), 'app/' + f);
  for (const f of fs.readdirSync(path.join(ROOT, 'app/windows')).filter((x) => /\.(dll|ico)$/.test(x))) copy(path.join(ROOT, 'app/windows', f), 'app/windows/' + f);
  if (essai) fs.writeFileSync(path.join(STAGE, 'app/lib/version.json'), JSON.stringify({ ...info, version }));
  if (!essai) {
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
  }
  const { tmdbKey } = essai ? {} : JSON.parse(fs.readFileSync(path.join(ROOT, 'data/config.json'), 'utf8'));
  // Dernier contrôle : la clé de ce PC ne doit se trouver dans aucun fichier livré.
  if (tmdbKey) for (const f of fs.readdirSync(STAGE, { recursive: true, withFileTypes: true })) if (f.isFile() && fs.readFileSync(path.join(f.parentPath, f.name)).includes(tmdbKey)) throw new Error(`Arrêt : la clé TMDB est dans ${f.name}`);
  if (!essai) console.log('Clé TMDB absente des fichiers livrés : chacun met la sienne');

  const refs = ['/r:System.dll', '/r:System.Core.dll', '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll', '/r:Microsoft.CSharp.dll'];
  const win = path.join(ROOT, 'app/windows');
  csc(path.join(STAGE, 'Nexus Films.exe'), '/target:winexe', '/win32icon:' + path.join(win, 'icone.ico'), ...refs, ...['Core', 'WinForms'].map((n) => '/r:' + path.join(win, `Microsoft.Web.WebView2.${n}.dll`)), path.join(win, 'NexusFilms.cs'));
  fs.writeFileSync(path.join(WORK, 'Numero.cs'), `[assembly: System.Reflection.AssemblyVersion("${[...version.split('.'), 0, 0, 0].slice(0, 4).join('.')}")]\nstatic class Numero { public const string Version = "${version}"; }\n`);
  csc(path.join(WORK, 'Paquet.exe'), '/target:exe', 'Paquet.cs', 'Commun.cs');
  const setup = (out, ...more) => csc(path.join(WORK, out), ...more, '/target:winexe', '/win32icon:' + path.join(ROOT, 'app/windows/icone.ico'), '/win32manifest:Installateur.manifest', '/resource:' + path.join(ROOT, 'app/public/assets/icone.png') + ',logo.png', ...refs, 'Installateur.cs', 'Commun.cs', path.join(WORK, 'Numero.cs'));
  if (!essai) setup('vide.exe'); setup('vide-maj.exe', '/define:MISE_A_JOUR');
  fs.mkdirSync(OUT, { recursive: true });
  if (!essai) execFileSync(path.join(WORK, 'Paquet.exe'), [STAGE, path.join(WORK, 'vide.exe'), path.join(OUT, 'Installer Nexus.exe')], { stdio: 'inherit' });
  // La mise à jour ne reprend ni Node.js ni FFmpeg, déjà installés : elle reste légère.
  fs.cpSync(STAGE, UPDATE, { recursive: true, filter: (f) => !['app/bin', 'Licences'].includes(path.relative(STAGE, f).replaceAll('\\', '/')) });
  execFileSync(path.join(WORK, 'Paquet.exe'), [UPDATE, path.join(WORK, 'vide-maj.exe'), essai ? path.resolve(sortie) : path.join(OUT, 'Mettre à jour Nexus.exe')], { stdio: 'inherit' });
} finally { fs.rmSync(WORK, { recursive: true, force: true }); }
