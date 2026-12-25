// Outils d'affichage communs.
export const $ = (s, el = document) => el.querySelector(s);

/** h('a.card', { href, onclick }, enfants…) */
export function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split('.');
  const el = document.createElement(tag || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k in el && k !== 'list' && !k.startsWith('aria')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}

/** Remplace le contenu d'un élément en ignorant les valeurs vides (null, false…). */
export const fill = (el, ...kids) => el.replaceChildren(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));

const PATHS = {
  play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/>',
  disk: '<rect x="3.5" y="6" width="17" height="12" rx="2.5"/><path d="M7 14.5h5"/><circle cx="16.5" cy="14.5" r=".9" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  swap: '<path d="M8 4.5v15M4.5 16L8 19.5 11.5 16M16 19.5v-15M12.5 8L16 4.5 19.5 8"/>',
  edit: '<path d="M4.5 19.5l1-4.2L16 4.8a2 2 0 0 1 2.8 0l.4.4a2 2 0 0 1 0 2.8L8.7 18.5z"/>', down: '<path d="M12 4v11.5M7 11l5 5 5-5M5 20h14"/>',
  user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.8 19.5c1-3.7 3.9-5.5 7.2-5.5s6.2 1.8 7.2 5.5"/>',
  heart: '<path d="M12 20S3.8 15.3 3.8 9.3A4.4 4.4 0 0 1 12 7.1a4.4 4.4 0 0 1 8.2 2.2C20.2 15.3 12 20 12 20z"/>',
  star: '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/>',
  share: '<circle cx="6.5" cy="12" r="2.6"/><circle cx="17" cy="6" r="2.6"/><circle cx="17" cy="18" r="2.6"/><path d="m8.8 10.7 5.9-3.4M8.8 13.3l5.9 3.4"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V7A2.5 2.5 0 0 0 13 4.5H7A2.5 2.5 0 0 0 4.5 7v6A2.5 2.5 0 0 0 7 15.5h1.5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  film: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M8 5v14M16 5v14M3.5 12h17"/>',
  left: '<path d="m14.5 5-7 7 7 7"/>', right: '<path d="m9.5 5 7 7-7 7"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  folder: '<path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v4h-4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  out: '<path d="M13.5 5H19v5.5M19 5l-8 8M17 14v3a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3"/>',
  back10: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 3.5v4h4"/><text x="12.2" y="15" text-anchor="middle">10</text>',
  fwd10: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v4h-4"/><text x="11.8" y="15" text-anchor="middle">10</text>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  subs: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M6.5 14.5h5M14 14.5h3.5M6.5 11h2.5M11.5 11h6"/>',
  min: '<path d="M6 12.5h12"/>', max: '<rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/>', unmax: '<rect x="5.5" y="8.5" width="10" height="10" rx="2.3"/><path d="M9 5.5h7a2.5 2.5 0 0 1 2.5 2.5v7"/>',
  full: '<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/>',
};
export function icon(name) {
  const t = document.createElement('template');
  t.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
  return t.content.firstChild;
}

const SIZES = { poster: 'w342', thumb: 'w300', backdrop: 'w780', hero: 'w1280', profile: 'w185', logo: 'w500', prov: 'w92' };
export const img = (path, kind) => (path ? `https://image.tmdb.org/t/p/${SIZES[kind]}${path}` : '');

export async function api(path, data, opts = {}) {
  let res;
  try {
    res = await fetch('/api/' + path, data === undefined ? opts : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Nexus': '1' }, body: JSON.stringify(data), ...opts });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw Object.assign(new Error('Nexus Films ne répond plus. Ferme-le et rouvre-le.'), { code: 'down' });
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || 'Quelque chose a coincé. Réessaie.'), { code: out.code, status: res.status });
  return out;
}

export function toast(message, kind = '', ms = 4200) {
  const el = h('div.toast' + (kind ? '.' + kind : ''), message);
  const box = $('#toasts');
  box.append(el);
  box.popover = 'manual'; // passe devant les fenêtres ouvertes
  if (box.matches(':popover-open')) box.hidePopover();
  box.showPopover();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, ms);
}

export function dialog(title, content, cls = '') {
  const d = h('dialog.dlg' + (cls ? '.' + cls : ''), { 'aria-label': title, onclick: (e) => { if (e.target === d) d.close(); }, onclose: () => d.remove() },
    h('header', h('h2', title), h('button.round', { type: 'button', 'aria-label': 'Fermer', onclick: () => d.close() }, icon('x'))),
    h('div.dlg-body', content));
  document.body.append(d);
  d.showModal();
  return d;
}

/** Boutons réduire / agrandir / fermer, seulement dans l'application Windows (elle n'a pas de barre de titre). */
export const host = window.chrome?.webview;
export function windowButtons() {
  if (!host) return null;
  const b = (name, label, act) => h('button.' + name, { type: 'button', tabIndex: -1, 'aria-label': label, onclick: () => host.postMessage('fenetre:' + act) }, icon(name));
  const max = b('max', 'Agrandir', 'agrandir');
  max.append(icon('unmax'));
  return h('div.wbtns', b('min', 'Réduire', 'reduire'), max, b('x', 'Fermer', 'fermer'));
}

export const hms = (s) => { s = Math.max(0, Math.floor(s || 0)); const m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'), H = Math.floor(s / 3600); return H ? `${H}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
export const runtime = (m) => (m ? (m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${m} min`) : '');
export const size = (b) => (b >= 1073741824 ? (b / 1073741824).toFixed(1).replace('.', ',') + ' Go' : Math.round(b / 1048576) + ' Mo');
export const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;
