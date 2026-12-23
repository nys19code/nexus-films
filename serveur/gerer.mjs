// Pour toi, sur le VPS : voir, retirer ou bloquer un profil.
//   node gerer.mjs liste | supprimer <pseudo> | bloquer <pseudo>
import fs from 'node:fs';
import path from 'node:path';
import { PSEUDO } from './profils.mjs';

const dir = path.resolve(process.env.DONNEES || './donnees'), [act, name = ''] = process.argv.slice(2);
const all = fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && PSEUDO.test(d.name)).map((d) => d.name) : [];
if (act === 'liste') {
  for (const n of all) { try { const f = JSON.parse(fs.readFileSync(path.join(dir, n, 'fiche.json'))); console.log(`@${n}  ${f.name || '-'}  ${f.seen?.length ?? 0} films vus, modifié le ${new Date(f.updated).toLocaleDateString('fr-FR')}`); } catch { console.log(`@${n}  (abîmé)`); } }
  console.log(`${all.length} profil(s)`);
} else if ((act === 'supprimer' || act === 'bloquer') && PSEUDO.test(name)) {
  if (act === 'bloquer') fs.appendFileSync(path.join(dir, 'bloques.txt'), name + '\n');
  if (all.includes(name)) fs.rmSync(path.join(dir, name), { recursive: true });
  console.log(all.includes(name) ? `@${name} est supprimé.` : `@${name} n'existait pas.`, act === 'bloquer' ? 'Ce pseudo ne pourra plus servir.' : '');
  console.log('Redémarre le serveur pour qu\'il disparaisse aussi des recherches : sudo systemctl restart nexus-films');
} else { console.log('node gerer.mjs liste | supprimer <pseudo> | bloquer <pseudo>'); process.exit(1); }
