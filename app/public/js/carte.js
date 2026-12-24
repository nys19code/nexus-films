// Carte de visite du profil : une image dessinée ici, sur l'ordinateur, que l'on copie ou enregistre pour l'envoyer.
import { img } from './ui.js';

const W = 1200, PAD = 48, ZOOM = 1.6;
const C = { bg: '#101116', panel: '#22242B', text: '#F5F5F7', dim: '#A3A5AE' };

/** Charge une image, ou null si elle manque. « ?carte » : version à part dans le cache, que l'on a le droit de dessiner. */
const load = (src) => new Promise((done) => {
  if (!src) return done(null);
  const i = new Image();
  if (src.startsWith('http')) { i.crossOrigin = 'anonymous'; src += '?carte'; }
  i.onload = () => done(i); i.onerror = () => done(null);
  i.src = src;
});

/** @param p {name, tag, colors: [fond, texte], face, banner, bannerY, seen, films: [{title, poster}], cups: [{name, src}]} */
export async function drawCard(p) {
  const [logo, face, banner, posters, cups] = await Promise.all([load('/assets/icone.png'), load(p.face), load(p.banner),
    Promise.all(p.films.map((f) => load(img(f.poster, 'poster')))), Promise.all(p.cups.map((c) => load(c.src))), document.fonts.ready]);
  const top = 280, both = p.films.length > 0 && p.cups.length > 0, rowY = 478;
  const pw = both ? 124 : 156, ph = pw * 1.5, cw = both ? 118 : 200;
  const H = p.films.length || p.cups.length ? rowY + Math.max(p.films.length ? ph : 0, p.cups.length ? cw + 52 : 0) + PAD : 420;
  const canvas = Object.assign(document.createElement('canvas'), { width: W * ZOOM, height: Math.round(H * ZOOM) }), g = canvas.getContext('2d');
  const css = getComputedStyle(document.documentElement), font = (weight, size) => `${weight} ${size}px ${css.getPropertyValue('--font') || 'sans-serif'}`;
  g.scale(ZOOM, ZOOM); g.imageSmoothingQuality = 'high'; g.textBaseline = 'alphabetic';

  const clip = (path, draw) => { g.save(); g.beginPath(); path(); g.clip(); draw(); g.restore(); };
  const cover = (i, x, y, w, h, at = 0.5) => { const k = Math.max(w / i.naturalWidth, h / i.naturalHeight), iw = i.naturalWidth * k, ih = i.naturalHeight * k; g.drawImage(i, x + (w - iw) / 2, y + (h - ih) * at, iw, ih); };
  const write = (text, x, y, f, color, max = Infinity, align = 'left') => {
    g.font = f; g.fillStyle = color; g.textAlign = align;
    if (g.measureText(text).width > max) { let c = [...text]; while (c.length && g.measureText(c.join('') + '…').width > max) c.pop(); text = c.join('').trimEnd() + '…'; }
    g.fillText(text, x, y);
    return g.measureText(text).width;
  };
  /** Texte centré sur deux lignes au plus. */
  const two = (text, x, y, f, color, max) => {
    g.font = f;
    const words = text.split(' '); let first = words.shift();
    while (words.length && g.measureText(first + ' ' + words[0]).width <= max) first += ' ' + words.shift();
    write(first, x, y, f, color, max, 'center');
    if (words.length) write(words.join(' '), x, y + 19, f, color, max, 'center');
  };

  g.fillStyle = C.bg; g.fillRect(0, 0, W, H);
  // bannière
  clip(() => g.rect(0, 0, W, top), () => {
    if (banner) cover(banner, 0, 0, W, top, p.bannerY / 100);
    else { const d = g.createLinearGradient(0, 0, W, top); d.addColorStop(0, '#30333D'); d.addColorStop(1, '#191B21'); g.fillStyle = d; g.fillRect(0, 0, W, top); }
    const shade = g.createLinearGradient(0, 0, 0, 130); shade.addColorStop(0, 'rgba(8,8,8,.72)'); shade.addColorStop(1, 'rgba(8,8,8,0)'); g.fillStyle = shade; g.fillRect(0, 0, W, 130);
  });
  // logo Nexus
  if (logo) clip(() => g.roundRect(32, 28, 46, 46, 11), () => g.drawImage(logo, 32, 28, 46, 46));
  const n = write('Nexus ', 92, 60, font(400, 26), C.text); write('Films', 92 + n, 60, font(700, 26), C.text);
  // photo de profil
  const r = 84, cx = PAD + r, cy = top + 30;
  g.fillStyle = C.bg; g.beginPath(); g.arc(cx, cy, r + 8, 0, 7); g.fill();
  clip(() => g.arc(cx, cy, r, 0, 7), () => { g.fillStyle = '#3A3D48'; g.fillRect(cx - r, cy - r, r * 2, r * 2); if (face) cover(face, cx - r, cy - r, r * 2, r * 2); });
  if (!face) write([...p.name][0].toUpperCase(), cx, cy + 25, font(650, 70), C.text, r * 2, 'center');
  // nombre de films vus
  const count = p.seen.toLocaleString('fr-FR'); g.font = font(700, 62);
  const side = Math.max(g.measureText(count).width, 110);
  write(count, W - PAD, 356, font(700, 62), C.text, Infinity, 'right'); write(p.seen > 1 ? 'films vus' : 'film vu', W - PAD, 388, font(400, 22), C.dim, Infinity, 'right');
  // pseudo et tag
  const nx = cx + r + 28; let tagW = 0;
  if (p.tag) { g.font = font(650, 20); tagW = Math.min(g.measureText(p.tag).width + 36, 330); }
  const room = W - PAD - side - 40 - nx - (tagW && tagW + 18); let big = 46;
  while (big > 28) { g.font = font(700, big); if (g.measureText(p.name).width <= room) break; big -= 2; } // un long pseudo est écrit plus petit
  const nw = write(p.name, nx, 351 + big * 0.3, font(700, big), C.text, room);
  if (p.tag) { g.fillStyle = p.colors[0]; g.beginPath(); g.roundRect(nx + nw + 18, 331, tagW, 40, 20); g.fill(); write(p.tag, nx + nw + 18 + tagW / 2, 358, font(650, 20), p.colors[1], tagW - 30, 'center'); }
  // films favoris
  if (p.films.length) {
    write(p.films.length > 1 ? 'Films favoris' : 'Film favori', PAD, rowY - 20, font(650, 22), C.text);
    p.films.forEach((f, i) => {
      const x = PAD + i * (pw + 14);
      clip(() => g.roundRect(x, rowY, pw, ph, 12), () => {
        g.fillStyle = C.panel; g.fillRect(x, rowY, pw, ph);
        if (posters[i]) cover(posters[i], x, rowY, pw, ph); else two(f.title, x + pw / 2, rowY + ph / 2, font(600, 16), C.dim, pw - 16);
      });
    });
  }
  // trophées de la vitrine
  if (p.cups.length) {
    const x0 = both ? W - PAD - 3 * cw - 24 : PAD;
    write(p.cups.length > 1 ? 'Trophées' : 'Trophée', x0, rowY - 20, font(650, 22), C.text);
    p.cups.forEach((c, i) => { const x = x0 + i * (cw + 12); if (cups[i]) g.drawImage(cups[i], x, rowY, cw, cw); two(c.name, x + cw / 2, rowY + cw + 22, font(600, 15), C.text, cw + 4); });
  }
  return canvas;
}
