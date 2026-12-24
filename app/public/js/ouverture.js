// L'ouverture de Nexus, au lancement : le clap claque, puis on plonge dans le N jusqu'à l'accueil.
// Chargé avant la page, pour couvrir l'écran dès la première image. L'accueil se prépare derrière et prévient avec window.accueilPret() ;
// app.js attend window.ouverture avant d'afficher un message.
// Tout bouge avec transform et opacity : l'animation reste fluide pendant que l'accueil se prépare derrière.
window.ouverture = (async () => {
  let deja = true;
  try { deja = !!sessionStorage.getItem('ouverture'); sessionStorage.setItem('ouverture', '1'); } catch { /* stockage refusé : pas d'animation */ }
  if (deja) return; // la page se recharge, Nexus était déjà ouvert

  const CLAP = 585, PLONGEE = 985, FONDU = 1720; // en millisecondes, les mêmes que dans outils/ouverture/son.py
  const N = 'M929.9 450.5L929.7 807.5L929 862.5L926 882.5L921 897.5L917 905.5L912.9 911.5L904.5 920L897.5 925L891.5 928L875.5 933L859.5 935L816.5 934.9L791.5 931.9L773.5 927L757.5 919.9L740.5 909L722 891.5L692 855.5L673.9 831.5L644 794.5L622.8 766.5L567.1 696.5L560 686.5L483.5 590.1L483 912.5L480 921.5L477.5 924.6L470.5 929L466.5 930L426.5 930L341.5 930L334.5 927.8L328.5 923.4L324 916.5L322.2 910.5L321.2 898.5L321.5 450.4L574.5 450.2L683 590.5L760.5 687.9L761 638.5L760 450.5Z';
  const BARRE = 'M930 437.5L928.5 439L322.5 439L321.4 437.5L321.2 426.5L322 408.5L323.2 401.5L328 387.5L335.5 377.3L345.5 370L356.5 367L364.5 366.7L879.5 366.2L899.5 367L906.5 369L915.5 374.4L922 381.5L926 389.5L929 401.5L929.9 410.5ZM520 376.5L448.5 376L434 392.5L402.2 431.5L473.5 432ZM704.3 376.5L633.5 376L622.1 388.5L587.2 431.5L658.5 431.9ZM880 376.5L808.5 376L771 420.5L763 430.5L763 431.5L833.5 432Z';
  const BRAS = 'M323.1 330.5L323.2 313.5L326 304.5L331.2 296.5L339.5 289L347.5 285L352.5 283.1L362.5 281.2L367.5 281L389.5 277L428.5 272L444.5 269L489.5 262.9L491.5 262L544.5 255L546.5 254.1L578.5 250L580.5 249L592.5 248L594.5 247L611.5 245L620.5 243L646.5 240L655.5 238L693.5 233L695.5 232L707.5 231L716.5 229L769.5 222L771.5 221L789.5 219L798.5 217L803.5 216.9L805.5 216L810.5 215.9L812.5 215L850.5 210L852.5 209.1L865.5 207.9L867.5 207L888.5 204L903.5 204.1L912.5 208L920.9 217.5L924.8 226.5L926.5 234.1L927.9 240.5L928.5 252.5L927.9 259.5L923.8 269.5L919.3 274.5L913.5 279L906.5 282L896.5 283.9L707.5 310L683.5 313.9L671.5 315L641.5 319.9L521.5 336L511.5 338L506.5 338.1L458.5 344.9L356.5 357.7L344.5 356.9L336.5 353.9L329 346.5L327.2 343.5ZM762.1 293.5L791.5 290L831.5 283.9L865 227.5L871 216.5L870.6 215.5L802.5 225L767 283.5ZM704 240.5L695.5 241L634.5 250.1L599.1 308.5L595.4 315.5L595.3 317.5L664.3 307.5ZM535.3 264.5L532.5 264.1L502.5 269L469.5 273.1L465.6 274.5L432.9 328.5L429.1 333.5L425.5 340.5L426.5 341L436.5 339.9L494.5 332L504 317.5Z';
  const COULEURS = ['#E50914', '#1F5BFF', '#1FA2FF', '#F5F5F7', '#E50914', '#7A2BFF', '#1FA2FF', '#FFB020']; // celles des applis
  const el = (cls, parent, html = '') => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; parent.append(e); return e; };
  const svg = (dedans) => `<svg viewBox="102 46 1047 1047" fill="#fff" fill-rule="evenodd">${dedans}</svg>`;

  const barre = (visible) => { document.documentElement.style.overflow = visible ? '' : 'hidden'; }; // la barre de défilement resterait par-dessus le noir
  barre(false);
  const fenetre = window.chrome?.webview, pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const boite = el('ouverture', document.body); if (fenetre) boite.style.background = '#000'; // la fenêtre Windows s'ouvre déjà en noir
  boite.setAttribute('aria-hidden', 'true');
  const noir = el('o-noir', boite), scene = el('o-scene', boite), marque = el('o-marque', boite);
  const corps = el('o-corps', marque, svg(`<path d="${N}"/><path d="${BARRE}"/>`)), bras = el('o-bras', marque, svg(`<path d="${BRAS}"/>`));
  // Les rayons de couleur apparaissent d'abord dans le N.
  let arrets = ''; const pas = 1 / 22;
  for (let i = 0; i < 22; i++) { const c = COULEURS[(i * 5 + 1) % COULEURS.length], a = i * pas; arrets += `<stop offset="${a}" stop-color="${c}" stop-opacity=".25"/><stop offset="${a + pas * .5}" stop-color="${c}"/><stop offset="${a + pas}" stop-color="${c}" stop-opacity=".25"/>`; }
  const lueur = el('o-corps', marque, svg(`<linearGradient id="o-rayons">${arrets}</linearGradient><path d="${N}" fill="#000"/><path d="${N}" fill="url(#o-rayons)"/>`));
  const eclair = el('o-eclair', boite);

  const taille = Math.min(innerWidth, innerHeight) * .46, base = taille * 2;
  marque.style.width = marque.style.height = base + 'px'; marque.style.margin = `${-base / 2}px 0 0 ${-base / 2}px`;
  marque.style.opacity = lueur.style.opacity = eclair.style.opacity = noir.style.opacity = 0;

  const fini = new Promise((ok) => { boite.fermer = ok; });
  let prete = false; const accueil = new Promise((ok) => { window.accueilPret = ok; }); accueil.then(() => { prete = true; });
  const son = new Audio(); let mode = 'son', passe = false;
  const decor = () => { barre(true); fenetre?.postMessage('ouverture:fin'); }; // l'accueil va apparaître
  const enlever = () => { if (!boite.isConnected) return; decor(); boite.remove(); boite.fermer(); };
  const passer = (e) => {
    e?.preventDefault(); e?.stopPropagation();
    if (passe) return; passe = true; decor();
    boite.animate([{ opacity: getComputedStyle(boite).opacity }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).finished.then(enlever, enlever);
    const baisse = setInterval(() => { son.volume = Math.max(0, son.volume - .12); if (!son.volume) { son.pause(); clearInterval(baisse); } }, 30);
  };
  const touche = (e) => { if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) passer(e); };
  boite.addEventListener('pointerdown', passer); addEventListener('keydown', touche, true);
  fini.then(() => removeEventListener('keydown', touche, true));

  try {
    const charge = Promise.all([
      fetch('/api/ouverture').then((r) => r.json()).then((r) => { mode = r.mode; }),
      fetch('/assets/ouverture.mp3').then((r) => r.blob()).then((b) => { son.src = URL.createObjectURL(b); }),
    ]).catch(() => {});
    await Promise.race([charge, new Promise((r) => setTimeout(r, 700))]);
    const deuxImages = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (document.hidden) await new Promise((r) => document.addEventListener('visibilitychange', r, { once: true })); // la fenêtre se montre quand la page est prête
    if (mode === 'non') { enlever(); return; }
    let avance = 0;
    if (fenetre) { // la fenêtre Windows a déjà joué le début, jusqu'au clap ouvert (Curtain, dans NexusFilms.cs) : on prend la suite dans la même position
      avance = 420; marque.style.opacity = 1; marque.style.transform = 'scale(.52)'; bras.style.transform = 'rotate(-17.5deg)';
      await deuxImages();
      await Promise.race([new Promise((ok) => { fenetre.addEventListener('message', (e) => { if (e.data === 'ouverture:go') ok(); }); fenetre.postMessage('ouverture:prete'); }), pause(1500)]);
    } else await deuxImages();
    if (passe) return fini;

    const joue = (e, images, debut, fin, easing = 'linear') => e.animate(images, { delay: debut, duration: fin - debut, easing, fill: 'both' });
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { // animations coupées dans Windows ou macOS : un simple fondu
      marque.style.opacity = 1; fenetre?.postMessage('ouverture:vue');
      await joue(boite, [{ opacity: 1 }, { opacity: 0 }], 350, 650).finished; enlever(); return;
    }
    const s = (k) => `scale(${k})`, tourne = (d) => `rotate(${d}deg)`;
    joue(noir, [{ opacity: 0 }, { opacity: 1 }], avance, avance + 380);
    joue(marque, [{ opacity: 0 }, { opacity: 1 }], 0, 260, 'ease-out');
    marque.animate([
      { transform: s(.36), offset: 0, easing: 'cubic-bezier(.2,.75,.25,1)' }, { transform: s(.52), offset: 400 / 1900 }, { transform: s(.52), offset: 480 / 1900, easing: 'ease-in' },
      { transform: s(.5), offset: CLAP / 1900, easing: 'ease-out' }, { transform: s(.465), offset: 640 / 1900, easing: 'cubic-bezier(.3,0,.3,1)' }, { transform: s(.5), offset: 830 / 1900, easing: 'ease-in-out' },
      { transform: s(.47), offset: PLONGEE / 1900, easing: 'cubic-bezier(.7,0,.9,.5)' }, { transform: s(7), offset: 1 }], { duration: 1900, fill: 'both' });
    bras.animate([
      { transform: tourne(0), offset: 0, easing: 'cubic-bezier(.3,0,.2,1)' }, { transform: tourne(-17.5), offset: 400 / 900 }, { transform: tourne(-17.5), offset: 490 / 900, easing: 'cubic-bezier(.6,0,1,.8)' },
      { transform: tourne(7.8), offset: CLAP / 900, easing: 'ease-out' }, { transform: tourne(4.6), offset: 645 / 900, easing: 'ease-in' }, { transform: tourne(7.8), offset: 710 / 900 }, { transform: tourne(7.8), offset: 1 }], { duration: 900, fill: 'both' });
    joue(eclair, [{ opacity: 0, transform: 'scaleX(.1)' }, { opacity: .95, transform: 'scaleX(.6)', offset: .12 }, { opacity: 0, transform: 'scaleX(1.25)' }], CLAP - 15, CLAP + 330, 'ease-out');
    joue(lueur, [{ opacity: 0 }, { opacity: 1 }], CLAP + 40, PLONGEE - 40, 'ease-in');
    marque.animate([{ opacity: 1 }, { opacity: 0 }], { delay: 1330, duration: 290, easing: 'ease-in', fill: 'forwards' });

    // Les rayons partent du N et passent de chaque côté de l'écran.
    let graine = 5; const alea = (a, b) => { graine = (graine * 16807) % 2147483647; return a + (b - a) * (graine / 2147483647); };
    const large = Math.max(innerWidth, 900);
    const rayons = (NB, depart, etale) => { for (let i = 0; i < NB; i++) {
      const r = el('o-rayon', scene), c = COULEURS[i % COULEURS.length], cote = i % 2 ? 1 : -1, x = cote * (.012 + (i / NB) * .3 + alea(0, .03)) * large, w = alea(2, 13), debut = depart + alea(0, etale), duree = alea(620, 860);
      r.style.width = w + 'px'; r.style.marginLeft = -w / 2 + 'px'; r.style.setProperty('--c', c);
      r.animate([
        { transform: `translate3d(${x * .12}px,0,-2600px)`, opacity: 0 }, { transform: `translate3d(${x * .5}px,0,-1500px)`, opacity: .9, offset: .32 },
        { transform: `translate3d(${x}px,0,300px)`, opacity: 1, offset: .8 }, { transform: `translate3d(${x * 1.25}px,0,780px)`, opacity: 0 }], { delay: debut, duration: duree, easing: 'cubic-bezier(.45,.05,.8,.6)', fill: 'both' }).finished.then(() => r.remove(), () => {});
    } };
    rayons(54, PLONGEE - 40, 430);
    if (avance) for (const a of boite.getAnimations({ subtree: true })) a.currentTime = avance;
    if (mode === 'son' && son.src) { son.volume = .55; son.currentTime = avance / 1000; son.play().catch(() => {}); }
    if (fenetre) deuxImages().then(() => fenetre.postMessage('ouverture:vue'));
    const debut = performance.now() - avance; setTimeout(enlever, 9000); // quoi qu'il arrive, l'accueil finit par se montrer
    await pause(1400 - avance);
    for (let i = 0; i < 12 && !prete && !passe; i++) { rayons(24, 0, 260); await Promise.race([accueil, pause(260)]); } // l'accueil n'est pas prêt : les rayons continuent, 3 secondes au plus
    await pause(FONDU - (performance.now() - debut));
    if (passe) return fini;
    decor();
    await joue(boite, [{ opacity: 1 }, { opacity: 0 }], 0, 580, 'cubic-bezier(.4,0,.6,1)').finished;
    enlever();
  } catch { enlever(); }
  return fini;
})();
