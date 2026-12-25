// Le petit fichier que Nexus lit pour savoir s'il existe une version plus récente : node outils/installateur/annoncer.mjs <fichiers…> > mise-a-jour.json
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function announce(files, version, notes) {
  const info = JSON.parse(fs.readFileSync(new URL('../../app/lib/version.json', import.meta.url), 'utf8'));
  return { version: version || info.version, nouveautes: notes || info.nouveautes, fichiers: Object.fromEntries(files.map((f) => { const b = fs.readFileSync(f); return [path.basename(f), { taille: b.length, sha256: createHash('sha256').update(b).digest('hex') }]; })) };
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) console.log(JSON.stringify(announce(process.argv.slice(2)), null, 2));
