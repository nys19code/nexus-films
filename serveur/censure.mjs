// Refuse les pseudos, noms et tags haineux ou insultants, même déguisés : « m0t », « m.o.t », « mooot », « m*t », lettres d'un autre alphabet…
import fs from 'node:fs';

const LOOKS = Object.fromEntries(Object.entries({ a: '4@аα', b: '8вβ', c: '(с¢', e: '3€еε', g: '69', h: 'н', i: '!ії¡ι', k: 'кκ', l: '£', m: 'м', n: 'пη', o: '0оοø', p: 'рρ', s: '5$ѕ§', t: '7+тτ', u: 'υµ', v: 'ν', x: 'х×', y: 'у¥', z: 'ζ' }).flatMap(([to, from]) => [...from].map((c) => [c, to])));
const SIGNS = /[卐卍\u0FD5-\u0FD8]|(?:ϟ|⚡\uFE0F?)\s*(?:ϟ|⚡)|(?<!\d)14[^\p{L}\d]*88(?!\d)/u; // symboles et code « 14 88 »

const any = (s) => (s.includes('|') ? `(?:${s})` : s);
const strong = [], alone = [], rules = [], fine = [];
for (const raw of fs.readFileSync(new URL('./mots-interdits.txt', import.meta.url), 'utf8').split(/\r?\n/)) {
  const line = raw.trim();
  if (!line || line.startsWith('#')) continue;
  try {
    if (line[0] === '~') rules.push(new RegExp(line.slice(1)));
    else if (line[0] === '!') fine.push(new RegExp(`(?<![a-z])${line.slice(1).trim().split(/\s+/).join('[^a-z]+')}s?(?![a-z])`, 'g'));
    else if (line[0] === '=' || /\s/.test(line)) alone.push(new RegExp(`(?<![a-z])${line.replace('=', '').trim().split(/\s+/).map(any).join('[^a-z]*')}s?(?![a-z])`));
    else strong.push(line);
  } catch { console.error('Mots interdits : cette ligne est ignorée, elle est mal écrite.'); }
}

/** Toutes les façons de lire un texte : chiffres pris pour des lettres ou non, lettres cachées par une étoile. */
function* readings(text) {
  let base = text.replace(/\p{Cf}/gu, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae');
  for (const f of fine) base = base.replace(f, ' ');
  const read = (one) => [...base].map((c) => (c === '1' || c === '|' ? one : LOOKS[c] || c)).join('');
  for (const t of new Set([base, read('i'), read('l')])) {
    if (/[*#]/.test(t)) for (const v of 'aeiou') yield t.replace(/[*#]/g, v);
    yield t;
  }
}
/** Ce qui rend deux noms identiques à l'œil : « Aléx », « a l e x » et « ALEX 🎬 » donnent tous « alex ». Les chiffres comptent : « Alex 2 » est un autre nom. */
export function sameName(value) {
  const base = String(value || '').replace(/\p{Cf}/gu, '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae');
  return [...base].map((c) => (/[^\x00-\x7f]/.test(c) && LOOKS[c]) || c).join('').replace(/[^\p{L}\p{N}]/gu, '') || base.replace(/\s/g, '');
}
export function refuse(value) {
  const text = String(value || '');
  if (!text) return false;
  if (SIGNS.test(text)) return true;
  for (const t of readings(text)) {
    const spaced = t.replace(/[^a-z0-9]+/g, ' ').trim().replace(/(?<![a-z0-9])[a-z](?: [a-z])+(?![a-z0-9])/g, (m) => m.replace(/ /g, '')); // « m o t » → « mot »
    const plain = spaced.replace(/\d+/g, ' '), joined = t.replace(/[^a-z]/g, '');
    for (const s of new Set([spaced, plain])) {
      const calm = s.replace(/([a-z])\1{2,}/g, '$1'), pair = s.replace(/([a-z])\1{2,}/g, '$1$1'), once = s.replace(/([a-z])\1+/g, '$1');
      if (alone.some((r) => r.test(s) || r.test(calm))) return true;
      if (rules.some((r) => r.test(s) || r.test(calm))) return true;
      if (strong.some((w) => s.includes(w) || pair.includes(w) || calm.includes(w) || once.includes(w))) return true;
    }
    if (strong.some((w) => w.length > 5 && joined.includes(w))) return true;
    if (!/\s/.test(text.trim()) && rules.some((r) => r.test(joined))) return true; // pseudo coupé par des signes
  }
  return false;
}
