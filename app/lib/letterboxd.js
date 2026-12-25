// Export Letterboxd (.zip, ou un des .csv qu'il contient) → films notés, films vus et watchlist. Et l'inverse : des fichiers que Letterboxd sait importer.
import zlib from 'node:zlib';

const MAX = 40_000_000;

/** Fichiers à la racine du zip (les dossiers « deleted » et « orphaned » sont ignorés). */
function unzip(buf, wanted) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('zip');
  const out = {};
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('zip');
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), nameLen = buf.readUInt16LE(at + 28), local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    if (wanted.includes(name.replace(/^letterboxd-[^/]*\//, ''))) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      out[name.split('/').pop()] = (method === 8 ? zlib.inflateRawSync(data, { maxOutputLength: MAX }) : data).toString('utf8');
    }
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
  }
  return out;
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell.replace(/\r$/, '')); rows.push(row); }
  const [head = [], ...lines] = rows;
  return lines.filter((l) => l.length > 1).map((l) => Object.fromEntries(head.map((k, i) => [k.trim(), l[i] ?? ''])));
}

/** Une note va de 0,5 à 5, par demi-étoile. */
export const isRating = (n) => typeof n === 'number' && n >= 0.5 && n <= 5 && Number.isInteger(n * 2);
const half = (v) => { const n = Number(v); return isRating(n) ? n : null; };
const films = (text) => parseCsv(text).filter((r) => r.Name).map((r) => ({ title: r.Name.trim(), year: Number(r.Year) || null, date: Date.parse(r['Watched Date'] || r.Date) || null, watched: !!r['Watched Date'], rating: half(r.Rating) }));

export function readExport(buf, name = '') {
  let rated = [], watched = [], wish = [];
  if (buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50) {
    const f = unzip(buf, ['ratings.csv', 'watched.csv', 'watchlist.csv', 'diary.csv']);
    if (!f['ratings.csv'] && !f['watched.csv'] && !f['watchlist.csv']) throw new Error('vide');
    rated = films(f['ratings.csv'] || ''); watched = films(f['watched.csv'] || ''); wish = films(f['watchlist.csv'] || '');
    // Le journal contient le vrai jour de visionnage (le plus récent si le film a été revu) ; ratings.csv n'a que le jour de la note.
    const days = new Map();
    for (const d of films(f['diary.csv'] || '')) if (d.watched && d.date > (days.get(d.title + d.year) || 0)) days.set(d.title + d.year, d.date);
    for (const x of [...rated, ...watched]) { const day = days.get(x.title + x.year); if (day) { x.date = day; x.watched = true; } }
  } else {
    const all = films(buf.toString('utf8'));
    if (!all.length) throw new Error('vide');
    if (/watchlist/i.test(name)) wish = all; // mêmes colonnes que watched.csv : seul le nom du fichier les distingue
    else { rated = all.filter((f) => f.rating); watched = all.filter((f) => !f.rating); }
  }
  const has = new Set(rated.map((f) => f.title + f.year));
  return { rated, wish, others: watched.filter((f) => !has.has(f.title + f.year)) };
}

/** Le jour, sans l'heure. Les dates venues de Letterboxd sont à minuit pile en temps universel : elles gardent leur jour partout. */
const day = (t) => { const d = new Date(t); return t % 86400_000 === 0 ? d.toISOString().slice(0, 10) : [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };
/** Letterboxd et les tableurs n'écrivent pas les guillemets de la même façon : un titre n'en contient donc jamais. */
const cell = (v) => { const s = String(v ?? '').replace(/["\\]/g, "'").replace(/\s+/g, ' ').trim(); return s.includes(',') ? `"${s}"` : s; };

/** Format décrit sur letterboxd.com/about/importing-data. Le numéro TMDB désigne le film exact ; le titre et l'année sont là pour s'y retrouver. */
export function writeCsv(list, { ratings = null, dates = false } = {}) {
  const head = ['tmdbID', 'Title', 'Year', ...(ratings ? ['Rating'] : []), ...(dates ? ['WatchedDate'] : [])];
  return [head, ...list.map((f) => [f.id, f.title, f.year, ...(ratings ? [isRating(ratings[f.id]) ? ratings[f.id] : ''] : []), ...(dates ? [f.at ? day(f.at) : ''] : [])])].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
