// Lecteur des films du disque.
import { h, icon, api, hms, toast, windowButtons } from './ui.js';
import { APPLE, PIECES, feed } from './flux.js';

const can = (t) => (window.MediaSource?.isTypeSupported(t) ? 1 : 0);
const CAPS = `hevc=${can('video/mp4; codecs="hvc1.2.4.L153.B0"')}&av1=${can('video/mp4; codecs="av01.0.08M.10"')}&vp9=${can('video/mp4; codecs="vp09.00.51.08"')}${APPLE ? '&apple=1' : ''}`;
const pref = { get: (k, d) => { try { return JSON.parse(localStorage.getItem('lecteur.' + k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem('lecteur.' + k, JSON.stringify(v)) };

export function openPlayer(page, fid, { leave }) {
  let info = null, mode = 'direct', offset = 0, audio = 0, cues = [], subId = null, load = 0, retries = 0, saved = 0, dead = false, dragging = false, hideTimer, cueText = '', wanted = 0, feeder = null;
  const video = h('video', { playsInline: true, volume: pref.get('volume', 1), muted: pref.get('muet', false) });
  const btn = (name, label, onclick, cls = '') => h('button.pbtn' + cls, { type: 'button', title: label, 'aria-label': label, onclick }, icon(name));
  const title = h('b'), sub = h('span');
  const playBtn = btn('play', 'Lecture (espace)', toggle, '.main');
  const muteBtn = btn('sound', 'Couper le son (M)', () => { video.muted = !video.muted; });
  const vol = h('input.vol', { type: 'range', min: 0, max: 1, step: 0.02, 'aria-label': 'Volume', oninput: () => { video.volume = Number(vol.value); video.muted = video.volume === 0; } });
  const seek = h('input.seek', { type: 'range', min: 0, max: 1, step: 1, value: 0, 'aria-label': 'Position dans le film' });
  const tip = h('span.tip', { hidden: true });
  const now = h('span.time', '0:00'), left = h('span.time', '');
  const caption = h('div.caption'), spin = h('div.spin', { hidden: true }), note = h('div.pnote', { hidden: true });
  const menu = h('div.pmenu', { hidden: true });
  const menuBtn = btn('subs', 'Langue et sous-titres', () => { menu.hidden = !menu.hidden; if (!menu.hidden) paintMenu(); });
  const root = h('section.player', { 'aria-label': 'Lecteur' }, video, caption, spin, note,
    h('header', btn('left', 'Retour (Échap)', exit), h('span.ptitle', title, sub), windowButtons()),
    h('footer', h('div.line', now, h('span.seekbox', seek, tip), left),
      h('div.line', playBtn, btn('back10', 'Reculer de 10 secondes (←)', () => jump(-10)), btn('fwd10', 'Avancer de 10 secondes (→)', () => jump(10)), muteBtn, vol, h('span.gap'), menuBtn, btn('full', 'Plein écran (F)', full)), menu));
  page.replaceChildren(root);

  const total = () => info?.duration || (Number.isFinite(video.duration) ? video.duration : 0);
  const time = () => offset + (video.currentTime || 0);

  async function start(t) {
    const my = ++load;
    wanted = t = Math.max(0, total() ? Math.min(t, total() - 2) : t);
    spin.hidden = false;
    feeder?.stop(); feeder = null;
    if (mode === 'direct') {
      offset = 0;
      if (!video.src.endsWith('/video/' + fid)) { video.src = '/video/' + fid; }
      video.currentTime = t;
    } else {
      video.pause();
      const s = await api(`start/${fid}?mode=${mode}&t=${t}`).catch(() => ({ t }));
      if (my !== load || dead) return;
      offset = s.t;
      const ask = `${fid}?mode=${mode}&audio=${audio}&t=${s.t}`;
      if (PIECES) feeder = feed(video, '/morceau/' + ask, { duration: total() - offset, broken, lost: () => start(time()) });
      else video.src = '/flux/' + ask;
    }
    video.play().catch((e) => { if (e.name === 'NotAllowedError') { spin.hidden = true; paintPlay(); } });
  }
  async function plan() {
    const m = await api(`media/${fid}?${CAPS}&audio=${audio}`);
    mode = m.mode;
    return m;
  }
  function goTo(t) {
    t = Math.max(0, Math.min(t, total() || t));
    if (mode === 'direct') { video.currentTime = t; return; }
    // Déjà en mémoire : pas besoin de relancer la conversion.
    const local = t - offset;
    for (let i = 0; i < video.buffered.length; i++) if (local >= video.buffered.start(i) && local < video.buffered.end(i) - 1) { video.currentTime = local; if (Math.abs(video.currentTime - local) < 1) return; }
    start(t);
  }
  let pending = null, jumpTimer;
  function jump(d) {
    pending = Math.max(0, Math.min((pending ?? time()) + d, total() - 1));
    paint(pending);
    clearTimeout(jumpTimer);
    jumpTimer = setTimeout(() => { const t = pending; pending = null; goTo(t); }, mode === 'direct' ? 0 : 350);
    wake();
  }
  function toggle() { if (video.paused) { if (!video.src && info) start(wanted); else video.play().catch(() => {}); } else video.pause(); wake(); }
  function full() { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {}); }
  function exit() { if (document.fullscreenElement) document.exitFullscreen(); leave(info?.file.film?.id); }

  function paintPlay() { const on = !video.paused; playBtn.replaceChildren(icon(on ? 'pause' : 'play')); playBtn.setAttribute('aria-label', on ? 'Pause (espace)' : 'Lecture (espace)'); playBtn.title = playBtn.getAttribute('aria-label'); }
  function paint(t = time()) {
    const d = total();
    if (!dragging) { seek.max = d || 1; seek.value = t; }
    const shown = dragging ? Number(seek.value) : t;
    seek.style.setProperty('--p', (d ? (shown / d) * 100 : 0) + '%');
    seek.setAttribute('aria-valuetext', `${hms(shown)} sur ${hms(d)}`);
    now.textContent = hms(shown);
    left.textContent = d ? '-' + hms(d - shown) : '';
    const text = cues.length ? cues.filter((c) => c.s <= t && t < c.e).map((c) => c.t).join('\n') : '';
    if (text !== cueText) { cueText = text; caption.replaceChildren(text ? h('span', text) : ''); }
  }
  function wake() {
    root.classList.remove('idle');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (!video.paused && menu.hidden && !dragging) root.classList.add('idle'); }, 2600);
  }
  function save(force) {
    const t = time(), d = total();
    if (!info || !d || video.readyState < 2 || (!force && Math.abs(t - saved) < 10)) return;
    saved = t;
    api('progress', { fid, t, d }, { keepalive: true }).catch(() => {});
  }
  function fail(message) {
    spin.hidden = true;
    note.hidden = false;
    note.replaceChildren(h('p', message), h('div.actions', info && h('button.btn', { type: 'button', onclick: () => api('open-file', { fid }).catch((e) => toast(e.message, 'bad')) }, icon('out'), 'Ouvrir avec un autre lecteur'), h('button.btn', { type: 'button', onclick: exit }, 'Retour')));
  }
  function paintMenu() {
    const item = (on, text, act) => h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(on), onclick: act }, on ? icon('check') : h('span.ic'), text);
    menu.replaceChildren(
      ...(info.audio.length > 1 ? [h('div', h('h3', 'Langue'), info.audio.map((a) => item(a.i === audio, a.label, async () => { if (a.i === audio) return; const t = time(); audio = a.i; pref.set('langue', a.lang); await plan(); paintMenu(); start(t); })))] : []),
      h('div', h('h3', 'Sous-titres'), item(subId === null, 'Aucun', () => pickSub(null)), info.subs.map((s) => item(subId === s.id, s.label, () => pickSub(s.id))), !info.subs.length && h('p.dim', 'Ce fichier n\'en contient pas.')),
      h('div', h('h3', 'Autre'), h('button', { type: 'button', onclick: () => { video.pause(); api('open-file', { fid }).catch((e) => toast(e.message, 'bad')); } }, icon('out'), 'Ouvrir avec un autre lecteur')));
  }
  async function pickSub(id) {
    subId = id; cues = []; paintMenu(); paint();
    if (id === null) return;
    const slow = setTimeout(() => toast('Je prépare les sous-titres. Sur un gros fichier, ça peut prendre une minute.'), 1200);
    try { const r = await api(`subs/${fid}/${id}`); if (subId === id) { cues = r.cues; paint(); } } catch (e) { toast(e.message, 'bad'); subId = null; paintMenu(); }
    clearTimeout(slow);
  }

  video.addEventListener('timeupdate', () => { if (pending === null) paint(); save(); });
  video.addEventListener('play', () => { paintPlay(); wake(); });
  video.addEventListener('pause', () => { paintPlay(); wake(); if (!dead) save(true); });
  video.addEventListener('playing', () => { spin.hidden = true; note.hidden = true; });
  video.addEventListener('waiting', () => { spin.hidden = false; });
  video.addEventListener('seeked', () => { if (video.paused) spin.hidden = true; paint(); });
  video.addEventListener('timeupdate', () => { if (video.currentTime > 30) retries = 0; });
  video.addEventListener('volumechange', () => { vol.value = video.muted ? 0 : video.volume; vol.style.setProperty('--p', vol.value * 100 + '%'); muteBtn.replaceChildren(icon(video.muted || !video.volume ? 'mute' : 'sound')); pref.set('volume', video.volume || 1); pref.set('muet', video.muted); });
  function broken() {
    if (dead || !video.getAttribute('src')) return;
    if (!info?.video) return fail(APPLE ? 'Il manque FFmpeg, l\'outil qui lit ce format. Quitte Nexus, rouvre-le et accepte le téléchargement.' : 'Nexus ne sait pas lire ce format. Ouvre-le avec un autre lecteur, par exemple VLC.'); // pas de ffmpeg pour convertir
    const t = Math.max(wanted, time() || 0);
    if (mode === 'convert' && retries++ > 1) return fail('Je n\'arrive pas à lire ce fichier. Il est peut-être abîmé.');
    mode = 'convert'; // dernier recours : ffmpeg refait toute la vidéo
    start(t);
  }
  video.addEventListener('error', broken);
  video.addEventListener('ended', () => {
    const t = time();
    if (mode !== 'direct' && total() && t < total() - 8 && retries++ < 3) return start(t); // flux coupé trop tôt
    save(true); exit();
  });
  seek.addEventListener('input', () => { dragging = true; paint(); wake(); });
  seek.addEventListener('change', () => { dragging = false; goTo(Number(seek.value)); seek.blur(); });
  seek.addEventListener('pointermove', (e) => { const r = seek.getBoundingClientRect(), x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); tip.hidden = false; tip.textContent = hms(x * total()); tip.style.left = x * 100 + '%'; });
  seek.addEventListener('pointerleave', () => { tip.hidden = true; });
  root.addEventListener('pointermove', wake);
  root.addEventListener('focusin', wake);
  video.addEventListener('click', () => { if (!menu.hidden) menu.hidden = true; else toggle(); });
  video.addEventListener('dblclick', full);
  const keys = (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const onButton = document.activeElement?.closest?.('button');
    const act = { ' ': onButton ? null : toggle, k: toggle, ArrowLeft: () => jump(-10), ArrowRight: () => jump(10), ArrowUp: () => { video.muted = false; video.volume = Math.min(1, video.volume + 0.05); wake(); }, ArrowDown: () => { video.volume = Math.max(0, video.volume - 0.05); wake(); }, f: full, m: () => { video.muted = !video.muted; }, Escape: () => { if (!menu.hidden) menu.hidden = true; else if (!document.fullscreenElement) exit(); } }[e.key];
    if (act) { e.preventDefault(); act(); }
  };
  const bye = () => save(true);
  addEventListener('keydown', keys);
  addEventListener('pagehide', bye);

  (async () => {
    spin.hidden = false;
    try {
      info = await plan();
      if (dead) return;
      const lang = pref.get('langue', '');
      const i = lang ? info.audio.findIndex((a) => a.lang === lang) : -1;
      if (i > 0) { audio = i; await plan(); }
      const f = info.file;
      title.textContent = f.film?.title || f.title;
      sub.textContent = f.film?.year || '';
      document.title = title.textContent + ' · Nexus Films';
      saved = info.resume;
      if (info.resume > 30) toast(`Reprise à ${hms(info.resume)}`);
      const forced = info.subs.find((s) => s.forced);
      if (forced) pickSub(forced.id);
      await start(info.resume || 0);
      paint(info.resume || 0);
    } catch (e) { fail(e.message); }
  })();
  vol.value = video.muted ? 0 : video.volume;
  vol.style.setProperty('--p', vol.value * 100 + '%');
  paintPlay(); wake();

  return () => { // appelé quand on quitte la page
    save(true);
    dead = true; load++;
    feeder?.stop();
    clearTimeout(hideTimer); clearTimeout(jumpTimer);
    removeEventListener('keydown', keys); removeEventListener('pagehide', bye);
    video.pause(); video.removeAttribute('src'); video.load();
  };
}
