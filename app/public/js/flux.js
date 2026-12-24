// Sur Mac, la fenêtre de Nexus ne sait pas lire une vidéo convertie en continu, comme le fait Chrome :
// la vidéo est donc demandée par petits morceaux, remis un à un au lecteur (Media Source Extensions).
const MSE = window.MediaSource || window.ManagedMediaSource;
export const APPLE = /Macintosh/.test(navigator.userAgent) && !/Chrome|Chromium|Firefox/.test(navigator.userAgent);
export const PIECES = APPLE && !!MSE;
export const plays = (type) => !!MSE?.isTypeSupported(type);

const AHEAD = 30, KEEP = 60; // secondes préparées d'avance, et gardées derrière
const hex = (x) => x.toString(16).padStart(2, '0');
const word = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const name = (b, i) => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);

/** L'en-tête complet (« moov ») au début de la vidéo, ou null s'il n'est pas encore arrivé en entier. */
export function header(b) {
  for (let i = 0; i + 8 <= b.length;) {
    const size = word(b, i);
    if (size < 8) return null;
    if (name(b, i + 4) === 'moov') return i + size <= b.length ? b.subarray(i, i + size) : null;
    i += size;
  }
  return null;
}

/** Les codecs annoncés par l'en-tête, comme le lecteur les attend : « avc1.640028,mp4a.40.2 ». */
export function codecs(moov) {
  const after = (k) => { for (let i = 4; i + 4 < moov.length; i++) if (name(moov, i) === k) return i + 4; return 0; };
  const out = [], two = (n) => String(n).padStart(2, '0');
  let i;
  if ((i = after('avcC'))) out.push('avc1.' + hex(moov[i + 1]) + hex(moov[i + 2]) + hex(moov[i + 3]));
  else if ((i = after('hvcC'))) {
    const p = moov[i + 1]; let flags = word(moov, i + 2), back = 0;
    for (let k = 0; k < 32; k++) { back = ((back << 1) | (flags & 1)) >>> 0; flags >>>= 1; }
    const limits = [...moov.subarray(i + 6, i + 12)]; while (limits.length && !limits.at(-1)) limits.pop();
    out.push(['hvc1', ['', 'A', 'B', 'C'][p >> 6] + (p & 31), back.toString(16).toUpperCase(), (p & 32 ? 'H' : 'L') + moov[i + 12], ...limits.map((x) => hex(x).toUpperCase())].join('.'));
  } else if ((i = after('av1C'))) out.push(`av01.${moov[i + 1] >> 5}.${two(moov[i + 1] & 31)}${moov[i + 2] & 128 ? 'H' : 'M'}.${moov[i + 2] & 64 ? (moov[i + 2] & 32 ? 12 : 10) : '08'}`);
  else if ((i = after('vpcC'))) out.push(`vp09.${two(moov[i + 4])}.${two(moov[i + 5])}.${two(moov[i + 6] >> 4)}`);
  if (after('mp4a')) out.push('mp4a.40.2');
  return out.join(',');
}

/** Remplit le lecteur au fur et à mesure. « broken » : format refusé ; « lost » : la conversion s'est arrêtée entre-temps. */
export function feed(video, url, { duration, broken, lost }) {
  const ms = new MSE(), link = URL.createObjectURL(ms), sid = crypto.randomUUID(), abort = new AbortController();
  let dead = false, sb = null;
  const sleep = (t) => new Promise((r) => setTimeout(r, t));
  const settle = (act) => new Promise((ok, ko) => {
    const end = (f) => (e) => { sb.removeEventListener('updateend', done); sb.removeEventListener('error', bad); f(e); };
    const done = end(ok), bad = end(() => ko(new Error('Vidéo refusée')));
    sb.addEventListener('updateend', done); sb.addEventListener('error', bad);
    try { act(); } catch (e) { end(ko)(e); }
  });
  const ahead = () => (video.buffered.length ? video.buffered.end(video.buffered.length - 1) - video.currentTime : 0);
  const tidy = async (keep) => { const to = video.currentTime - keep; if (video.buffered.length && to > video.buffered.start(0) + 1) await settle(() => sb.remove(0, to)); };
  async function append(data) {
    for (;;) {
      try { return await settle(() => sb.appendBuffer(data)); } catch (e) {
        if (e.name !== 'QuotaExceededError' || dead) throw e;
        await tidy(5); await sleep(500); // mémoire pleine : on attend que le film avance
        if (dead) return;
      }
    }
  }
  async function run() {
    if (ms.readyState !== 'open') await new Promise((r) => ms.addEventListener('sourceopen', r, { once: true }));
    let first = new Uint8Array(0);
    for (let n = 0; !dead; n++) {
      while (!dead && sb && ahead() > AHEAD) await sleep(400);
      if (dead) return;
      const r = await fetch(`${url}&sid=${sid}&n=${n}`, { signal: abort.signal });
      if (dead) return;
      if (r.status === 410) return lost();
      if (!r.ok) throw new Error('Conversion impossible');
      let data = new Uint8Array(await r.arrayBuffer());
      if (dead) return;
      const last = r.headers.get('X-Fin') === '1';
      if (!sb) {
        const all = new Uint8Array(first.length + data.length); all.set(first); all.set(data, first.length); first = data = all;
        const moov = header(all);
        if (!moov) { if (last) throw new Error('Vidéo vide'); continue; }
        const type = `video/mp4; codecs="${codecs(moov)}"`;
        if (!plays(type)) throw new Error('Format refusé : ' + type);
        sb = ms.addSourceBuffer(type);
        if (duration > 0) ms.duration = duration;
      }
      if (data.length) await append(data);
      if (dead) return;
      // La première image arrive parfois un peu après zéro : le lecteur l'attendrait sans fin.
      if (video.buffered.length && video.currentTime < video.buffered.start(0)) video.currentTime = video.buffered.start(0) + 0.001;
      if (last) { if (ms.readyState === 'open') ms.endOfStream(); return; }
      await tidy(KEEP);
    }
  }
  video.disableRemotePlayback = true;
  video.src = link;
  run().catch((e) => { if (!dead) { console.warn('Lecteur :', e.message); broken(); } });
  return { stop() {
    if (dead) return;
    dead = true; abort.abort(); URL.revokeObjectURL(link);
    fetch('/api/flux-stop', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nexus': '1' }, body: JSON.stringify({ sid }), keepalive: true }).catch(() => {});
  } };
}
