// Export Letterboxd (.zip, ou un des .csv qu'il contient) → films notés, films vus et watchlist.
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

const films = (text) => parseCsv(text).filter((r) => r.Name).map((r) => ({ title: r.Name.trim(), year: Number(r.Year) || null, date: Date.parse(r['Watched Date'] || r.Date) || null, watched: !!r['Watched Date'], rating: Number(r.Rating) || null }));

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
