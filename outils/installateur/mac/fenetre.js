// La fenêtre de Nexus Films sur Mac, avec les outils fournis par macOS (rien à compiler).
// osascript -l JavaScript fenetre.js <port> <icône>
ObjC.import('Cocoa');
ObjC.import('WebKit');

const garde = {}; // évite que macOS libère la fenêtre pendant qu'elle est ouverte

function menu(barre, titre, lignes) {
  const m = $.NSMenu.alloc.initWithTitle(titre);
  for (const [texte, action, touche] of lignes) {
    if (!texte) m.addItem($.NSMenuItem.separatorItem);
    else m.addItemWithTitleActionKeyEquivalent(texte, action, touche);
  }
  const place = $.NSMenuItem.alloc.init;
  place.submenu = m;
  barre.addItem(place);
}

function fenetre(url, icone) {
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy(0); // appli normale, avec son icône dans le Dock
  try { $.NSProcessInfo.processInfo.processName = 'Nexus Films'; } catch (e) { /* seulement le nom dans le menu */ }
  try { app.applicationIconImage = $.NSImage.alloc.initWithContentsOfFile(icone); } catch (e) { /* icône par défaut */ }

  // Fermer la fenêtre quitte Nexus, au lieu de le laisser ouvert dans le Dock.
  const quitter = function (note) { $.NSApplication.sharedApplication.terminate(null); };
  try {
    ObjC.registerSubclass({
      name: 'NexusDelegue',
      methods: {
        'windowWillClose:': { types: ['void', ['id']], implementation: quitter },
        'applicationShouldTerminateAfterLastWindowClosed:': { types: ['bool', ['id']], implementation: function (app) { return true; } },
      },
    });
    garde.delegue = $.NexusDelegue.alloc.init;
  } catch (e) {
    ObjC.registerSubclass({ name: 'NexusDelegue2', protocols: ['NSWindowDelegate'], methods: { 'windowWillClose:': quitter } });
    garde.delegue = $.NexusDelegue2.alloc.init;
  }
  app.delegate = garde.delegue;

  const barre = $.NSMenu.alloc.init;
  menu(barre, 'Nexus Films', [['Masquer Nexus', 'hide:', 'h'], [], ['Quitter Nexus', 'terminate:', 'q']]);
  menu(barre, 'Édition', [['Annuler', 'undo:', 'z'], ['Rétablir', 'redo:', 'Z'], [], ['Couper', 'cut:', 'x'], ['Copier', 'copy:', 'c'], ['Coller', 'paste:', 'v'], ['Tout sélectionner', 'selectAll:', 'a']]);
  menu(barre, 'Fenêtre', [['Réduire', 'performMiniaturize:', 'm'], ['Plein écran', 'toggleFullScreen:', 'f'], ['Fermer', 'performClose:', 'w']]);
  app.mainMenu = barre;

  const taille = $.NSMakeRect(0, 0, 1360, 860);
  const reglages = $.WKWebViewConfiguration.alloc.init;
  try { reglages.mediaTypesRequiringUserActionForPlayback = 0; } catch (e) { /* la lecture demandera un clic */ }
  try { reglages.preferences.setValueForKey($.NSNumber.numberWithBool(true), 'elementFullscreenEnabled'); } catch (e) { /* pas de plein écran dans le lecteur */ }
  const page = $.WKWebView.alloc.initWithFrameConfiguration(taille, reglages);

  // titre (1) + fermer (2) + réduire (4) + redimensionner (8)
  const win = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(taille, 15, 2, false);
  win.title = 'Nexus Films';
  win.releasedWhenClosed = false;
  win.contentMinSize = $.NSMakeSize(640, 480);
  try {
    win.appearance = $.NSAppearance.appearanceNamed('NSAppearanceNameDarkAqua');
    win.backgroundColor = $.NSColor.colorWithSRGBRedGreenBlueAlpha(16 / 255, 17 / 255, 22 / 255, 1);
    win.titlebarAppearsTransparent = true;
  } catch (e) { /* barre de titre ordinaire */ }
  win.delegate = garde.delegue;
  win.contentView = page;
  win.center;
  win.setFrameAutosaveName('NexusFilms');
  garde.win = win; garde.page = page;

  page.loadRequest($.NSURLRequest.requestWithURL($.NSURL.URLWithString(url)));
  win.makeKeyAndOrderFront(win);
  app.activateIgnoringOtherApps(true);
  app.run;
}

function run(argv) {
  const url = 'http://127.0.0.1:' + argv[0] + '/';
  try { fenetre(url, argv[1]); } catch (e) {
    // La fenêtre n'a pas pu s'ouvrir : Nexus reste utilisable dans le navigateur.
    const moi = Application.currentApplication();
    moi.includeStandardAdditions = true;
    moi.openLocation(url);
    moi.displayDialog('La fenêtre de Nexus n\'a pas pu s\'ouvrir, il est donc dans ton navigateur. Laisse ce message ouvert pendant que tu l\'utilises.\n\nDétail à envoyer : ' + e, { withTitle: 'Nexus Films', buttons: ['Quitter Nexus'], defaultButton: 1 });
  }
}
