const L = [[308, 240], [308, 307], [312, 353], [318, 407], [327, 457], [338, 503], [353, 543], [373, 577], [397, 607], [428, 640]];
const BODY = 'M0 1254V640H' + L.at(-1)[0] + [...L].reverse().slice(1).map(([x, y]) => `L${x} ${y}`).join('') + 'L303 230V0H954V230' + L.map(([x, y]) => `L${1257 - x} ${y}`).join('') + 'H1254V1254Z';
const FRONT = 'M0 1254V192H329A298 31 0 0 0 925 192H1254V1254Z';
const PLATE = { rect: 'M394 286H858A32 32 0 0 1 890 318V482A32 32 0 0 1 858 514H394A32 32 0 0 1 362 482V318A32 32 0 0 1 394 286Z',
  parch: 'M352 294C400 276 440 292 500 282S620 290 690 280 820 292 902 284C890 310 906 340 894 372S906 440 896 470 900 500 904 520C840 510 780 526 710 516S560 524 500 516 400 526 350 512C362 480 348 450 360 414S346 340 352 294Z',
  bois: 'M350 290L900 280L894 330L908 344L892 398L904 420L896 518L356 524L362 470L346 450L360 396L344 372Z',
  pierre: 'M368 282L560 286L700 280L884 288L898 330L890 420L900 500L872 520L640 514L500 522L372 514L354 470L362 380L352 320Z' };
const ST = 'stroke="#0b0705" stroke-linejoin="round"';
function plate(p, id) {
  const k = p.k || 'rect', d = PLATE[k], bg = lg([[0, p.bg[0]], [1, p.bg[1]]]);
  let o = `<path d="${d}" fill="${INK}" ${ST} stroke-width="8"/>`;
  if (k === 'rect') { o += `<rect x="372" y="296" width="508" height="208" rx="24" fill="${p.ring ? lg([[0, '#fff'], [.2, p.ring], [1, p.ring]]) : lg([[0, '#fff'], [.18, p.bg[0]], [1, p.bg[1]]])}"/><rect x="384" y="308" width="484" height="184" rx="14" fill="${bg}" ${ST} stroke-width="6"/><rect x="384" y="308" width="484" height="184" rx="14" fill="url(#ht)" opacity=".28"/><path d="M400 318H852" stroke="#fff" stroke-width="5" opacity=".28" stroke-linecap="round"/>`; }
  else o += `<path d="${d}" fill="${bg}" ${ST} stroke-width="10"/><path d="${d}" fill="url(#ht)" opacity=".25"/>`;
  if (k === 'bois') o += '<path d="M360 344Q500 332 640 346T894 338M356 400Q520 412 660 398T896 404M362 462Q500 450 620 464T898 456M470 300q30 14 70 4M700 492q40-12 90 2" fill="none" stroke="#0b0705" stroke-width="5" opacity=".45"/>';
  if (k === 'pierre') o += '<path d="M362 330l34 18 12 34M888 470l-40-14-10-30M640 516l-10-26 16-14M700 282l8 22-18 16" fill="none" stroke="#0b0705" stroke-width="5" opacity=".5"/>';
  if (k === 'parch') o += '<path d="M372 304q30 20 10 50M886 500q-30-18-14-48" fill="none" stroke="#6b3a1a" stroke-width="6" opacity=".5"/>';
  if (p.stars) o += Array.from({ length: 46 }, (_, i) => `<circle cx="${392 + (i * 97) % 468}" cy="${316 + (i * 61) % 170}" r="${1.5 + i % 3}" fill="#fff" opacity=".8"/>`).join('');
  if (p.code) o += '<g fill="#1fd15a" font-family="Consolas" font-size="19">' + Array.from({ length: 25 }, (_, i) => Array.from({ length: 9 }, (_, j) => `<text x="${392 + i * 19}" y="${328 + j * 20}" opacity="${((i * 7 + j * 5) % 10) / 24 + .05}">${'01ZX7E3KAN9T'[(i * 5 + j * 3) % 12]}</text>`).join('')).join('') + '</g>';
  if (p.tape) o += '<path d="M384 318H868V336H384ZM384 464H868V482H384Z" fill="#111"/>' + dash('M384 327H868', '#ffd21a', 18, '22 22') + dash('M384 473H868', '#ffd21a', 18, '22 22');
  if (p.drip) o += `<path d="M384 322A14 14 0 0 1 398 308H854A14 14 0 0 1 868 322V340q-6 26-14 0-8-14-16 4 -4 40-14 2-12-18-22-2-6 20-12 0-20-18-40-4-8 44-18 2-14-20-34-4-8 24-14 2-20-18-44-4-6 52-18 2-14-18-34-4-8 30-16 2-22-18-46-4-6 40-16 2-14-18-30-2-8 26-16 0-20-16-44-4-8 48-18 4-8-20-10-2z" fill="${p.drip}" ${ST} stroke-width="5"/>`;
  if (k !== 'parch') o += [[404, 328], [848, 328], [404, 472], [848, 472]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="15" fill="${G.or}" ${ST} stroke-width="7"/><circle cx="${x - 4}" cy="${y - 5}" r="3.500" fill="#fff"/>`).join('');
  const n = p.l.length, cy = n === 1 ? [402] : p.l[0].t.match(/^\d/) ? [382, 464] : [356, 444];
  return o + p.l.map((l, i) => `<g class="fit" data-cy="${cy[i]}" data-h="${l.h || (n === 1 ? 118 : 82)}" data-w="${n === 1 ? 420 : 400}" data-cap="${l.cap || .71}" data-tall="${l.tall || 1}" data-wide="${l.wide || 1}" data-slice="${l.slice || ''}" ${l.f ? 'filter="url(#rough)"' : ''}><text text-anchor="middle" font-family="${l.font}" font-weight="${l.w || 400}" ${l.i ? 'font-style="italic"' : ''} letter-spacing="${l.ls || 0}" ${l.rot ? `rotate="${l.rot}"` : ''} fill="${l.fill}" stroke="${l.sc || (l.ink === 0 ? (l.sw ? l.fill : 'none') : INK)}" stroke-width="${l.sw || (l.ink === 0 ? 0 : 13)}" stroke-linejoin="round" paint-order="stroke" ${l.stencil ? 'data-stencil="1"' : ''}>${l.t}</text></g>`).join('');
}
function trophy(id, t) {
  uid += 1; defs = '';
  const img = (n) => `<image href="${n}" width="1254" height="1254"/>`;
  if (t.brut) return `<svg id="${id}" viewBox="0 0 1254 1254">${img('marvel.png')}</svg>`;
  const c = 'c' + uid, base = img(`m-${t.m}.png`), all = !t.s ? base : `<g clip-path="url(#${c}b)">${base}</g>`;
  const [med, ...args] = t.g, medal = typeof MED[med] === 'function' ? MED[med](...args) : '';
  const body = (t.s ? both(SIDE[t.s]) : '') + all + (t.p ? img(`m-socle-${t.p}.png`) : '') + (t.t ? TOP[t.t]() + `<g clip-path="url(#${c}f)">${all}</g>${t.p ? `<g clip-path="url(#${c}f)">${img(`m-socle-${t.p}.png`)}</g>` : ''}` : '') + plate(t.pl, id)
    + `<g transform="translate(620 1030)"><circle r="121" fill="${INK}"/><circle r="113" fill="${{ argent: G.acier, platine: G.acier, obsidienne: G.acier, bronze: G.orange, rouille: G.orange }[t.m] || G.or}"/><circle r="99" fill="${INK}"/><g clip-path="url(#med)"><g transform="scale(.95)">${medal}</g><rect x="-100" y="-100" width="200" height="200" fill="url(#ht)" opacity=".12"/><path d="M-78 -40A88 88 0 0 1 -10 -86" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".55"/></g></g>`;
  return `<svg id="${id}" viewBox="0 0 1254 1254"><defs><clipPath id="${c}b"><path d="${BODY}"/></clipPath><clipPath id="${c}f"><path d="${FRONT}"/></clipPath>${defs}</defs>${body}</svg>`;
}
const gdefs = defs; // dégradés communs
const only = new URLSearchParams(location.search).get('ids'), ids = only ? only.split(',') : Object.keys(LIST), cols = Number(new URLSearchParams(location.search).get('cols')) || 8;
document.body.style.gridTemplateColumns = `repeat(${cols}, 480px)`;
document.body.innerHTML = `<svg style="position:absolute;width:0;height:0"><defs><pattern id="ht" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><circle cx="4.500" cy="4.500" r="2.300" fill="#1a0a04"/></pattern><clipPath id="med"><circle r="94"/></clipPath><filter id="rough" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence type="turbulence" baseFrequency=".02 .045" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>${gdefs}</defs></svg>` + ids.map((id) => trophy(id, LIST[id])).join('');
for (const g of document.querySelectorAll('.fit')) {
  const t = g.querySelector('text'), { cy, h, w, cap, tall, wide, slice } = g.dataset; t.setAttribute('font-size', h);
  const ls = parseFloat(t.getAttribute('letter-spacing')) || 0, len = t.getComputedTextLength() * wide, k = Math.min(1, w / len), size = h * k;
  t.setAttribute('font-size', size); t.setAttribute('letter-spacing', ls * k);
  t.setAttribute('transform', `translate(${626 + ls * k * wide / 2} ${+cy + size * cap * tall / 2}) scale(${wide} ${tall})`);
  if (t.dataset.stencil) { const W = t.getComputedTextLength(), n = t.textContent.length; for (let i = 0; i < n; i++) { const r = t.getExtentOfChar(i); g.insertAdjacentHTML('beforeend', `<rect x="${626 + r.x + r.width / 2 + ls * k / 2 - 3}" y="${cy - size * .4}" width="6" height="${size * .8}" fill="#4a4926"/>`); } }
  if (slice) g.insertAdjacentHTML('beforeend', `<path d="M400 ${+cy + 8}L852 ${+cy - 12}" stroke="#0b0705" stroke-width="9"/>`);
}
document.title = 'pret';
