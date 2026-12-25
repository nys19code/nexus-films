// Mise à jour : proposée à l'ouverture de Nexus, ou demandée depuis les réglages. Un clic suffit : téléchargement, installation, réouverture.
import { h, fill, api, toast, dialog } from './ui.js';

const mo = (b) => Math.max(1, Math.round(b / 1048576)) + ' Mo';
let follow = null;
/** Avancement envoyé par le serveur, de 0 à 1. */
export const majProgress = (x) => follow?.(x);

const link = (r, text) => h('a.btn', { href: r.page, target: '_blank', rel: 'noopener' }, text);

function offer(r) {
  const n = r.nouvelle, box = h('div.maj');
  let busy = false;
  const d = dialog(`Nexus ${n.version} est disponible`, box, 'maj-dlg');
  d.addEventListener('cancel', (e) => { if (busy) e.preventDefault(); });
  const lock = (on) => { busy = on; d.querySelector('header button').hidden = on; };
  // Un clic à côté ne ferme pas la fenêtre pendant le téléchargement.
  d.addEventListener('click', (e) => { if (busy && e.target === d) e.stopImmediatePropagation(); }, true);
  const wrong = (message) => { lock(false); fill(box, h('p.warn', { role: 'alert' }, message), h('p.dim', 'Ton Nexus actuel n\'a pas changé.'), h('div.actions', h('button.btn.play', { type: 'button', onclick: install }, 'Réessayer'), link(r, 'Page de téléchargement'))); };
  async function install() {
    const bar = h('i', { vars: { '--w': '0%' } }), gauge = h('span.gauge', { role: 'progressbar', 'aria-label': 'Avancement', 'aria-valuemin': 0, 'aria-valuemax': 100 }, bar), step = h('p', { role: 'status' }, 'Téléchargement…');
    const stop = h('button.btn', { type: 'button', onclick: () => { stop.disabled = true; api('maj-annuler', {}).catch(() => {}); } }, 'Annuler');
    lock(true);
    fill(box, step, gauge, h('div.actions', stop));
    follow = (x) => { const p = Math.round(x * 100); bar.style.setProperty('--w', p + '%'); gauge.setAttribute('aria-valuenow', p); if (p >= 100) { step.textContent = 'Vérification…'; stop.disabled = true; } };
    try {
      await api('maj', {});
      stop.hidden = true; step.textContent = 'Nexus se ferme, puis se rouvre à jour.';
      await api('maj-relancer', {});
      setTimeout(() => { if (d.open) wrong('Nexus n\'a pas pu se fermer pour se mettre à jour.'); }, 30_000);
    } catch (e) { if (e.message === 'Mise à jour annulée.') { lock(false); d.close(); } else wrong(e.message); } finally { follow = null; }
  }
  fill(box, h('p', `Tu as la version ${r.installee}. La mise à jour pèse ${mo(n.taille)}.`),
    n.nouveautes.length > 0 && h('ul', n.nouveautes.map((x) => h('li', x))),
    h('p.dim', 'Tes films vus, ta liste, ton profil et ta clé TMDB sont gardés.'),
    h('div.actions', h('button.btn.play', { type: 'button', onclick: install }, 'Mettre à jour'), h('button.btn', { type: 'button', onclick: () => d.close() }, 'Plus tard')));
  box.querySelector('.play').focus();
}

/** À l'ouverture : ne dit rien si tout est à jour, ou s'il n'y a pas d'Internet. */
export async function majAtStart() {
  const r = await api('maj').catch(() => null);
  if (!r) return;
  if (r.resultat?.ok) toast(`Nexus est à jour : version ${r.installee}.`);
  const free = () => !document.querySelector('dialog[open]') && !document.body.classList.contains('playing');
  if (r.resultat && !r.resultat.ok) {
    if (free()) dialog('La mise à jour n\'a pas marché', h('div.maj', h('p', `Tu as toujours la version ${r.installee}, et tes données n'ont pas bougé.`), h('div.actions', link(r, 'Page de téléchargement'))));
    return;
  }
  if (r.nouvelle && free()) offer(r);
}

/** La partie « Mises à jour » des réglages. */
export function majSection() {
  const says = h('p.dim', { role: 'status' }, 'Nexus regarde s\'il existe une nouvelle version à chaque ouverture.');
  const go = h('button.btn', { type: 'button', onclick: async () => {
    go.disabled = true; says.textContent = 'Recherche…';
    try {
      const r = await api('maj');
      says.textContent = r.nouvelle ? `La version ${r.nouvelle.version} est disponible. Tu as la version ${r.installee}.` : r.erreur || (r.installable ? `Tu as déjà la dernière version de Nexus (${r.installee}).` : `Version ${r.installee}. Cette copie est celle du projet : elle est toujours à jour, sans rien télécharger.`);
      if (r.nouvelle) offer(r);
    } catch (e) { says.textContent = e.message; }
    go.disabled = false;
  } }, 'Chercher une mise à jour');
  return h('section', h('h2', 'Mises à jour'), says, go);
}
