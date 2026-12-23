#!/bin/bash
# Démarre Nexus Films sur Mac : prépare le moteur (Node.js) la première fois, lance le serveur local, puis ouvre la fenêtre.
RES="$(cd "$(dirname "$0")/../Resources" && pwd)"
BASE="$HOME/Library/Application Support/Nexus Films"
ENGINE="$BASE/moteur"
LOG="$ENGINE/journal.txt"
VERSION="@VERSION@"
SITE="https://nodejs.org/dist/$VERSION"
PLACE="$(/usr/bin/defaults read -g AppleLocale 2>/dev/null)"; PLACE="${PLACE%%@*}"
export LANG="${PLACE:-fr_FR}.UTF-8"
mkdir -p "$BASE/data" "$ENGINE" || exit 1

ask() { # texte, boutons, numéro du bouton principal, icône
  /usr/bin/osascript -e 'on run a' -e 'activate' -e "display dialog (item 1 of a) with title \"Nexus Films\" buttons {$2} default button $3 with icon $4" -e 'end run' "$1" 2>/dev/null
}
stop() { ask "$1" '"Fermer"' 1 caution >/dev/null; exit 1; }

if [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then ARCH=arm64; SUM=@ARM64@; else ARCH=x64; SUM=@X64@; fi
NODE="$ENGINE/node-$VERSION-$ARCH"
if [ ! -x "$NODE" ]; then
  ask "Bienvenue ! Pour marcher, Nexus doit télécharger Node.js, un programme gratuit, depuis nodejs.org (environ 60 Mo). C'est à faire une seule fois." '"Annuler", "Continuer"' 2 note | grep -q Continuer || exit 0
  /usr/bin/osascript -e 'activate' -e 'display dialog "Téléchargement en cours. Nexus s’ouvrira tout seul dans un instant." with title "Nexus Films" buttons {"D’accord"} default button 1 with icon note' >/dev/null 2>&1 &
  WAIT=$!
  NAME="node-$VERSION-darwin-$ARCH"
  PACK="$ENGINE/node.tar.gz"
  /usr/bin/curl -fsSL --retry 2 --connect-timeout 20 -o "$PACK" "$SITE/$NAME.tar.gz"; GOT=$?
  kill "$WAIT" 2>/dev/null
  [ "$GOT" = 0 ] || stop "Le téléchargement n'a pas marché. Vérifie ta connexion internet, puis rouvre Nexus."
  # Le fichier doit être exactement celui publié par Node.js.
  echo "$SUM  $PACK" | /usr/bin/shasum -a 256 -c - >/dev/null 2>&1 || stop "Le fichier téléchargé est abîmé. Rouvre Nexus pour réessayer."
  /usr/bin/tar -xzOf "$PACK" "$NAME/bin/node" > "$NODE.nouveau" && chmod 755 "$NODE.nouveau" && mv -f "$NODE.nouveau" "$NODE" || stop "Nexus n'a pas pu s'installer. Vérifie qu'il reste de la place sur le disque."
  unlink "$PACK"
fi

# Le serveur s'arrête tout seul quand ce tuyau se ferme, donc quand la fenêtre est fermée.
PIPE="$ENGINE/vie-$$"
[ -e "$PIPE" ] || mkfifo "$PIPE" || exit 1
: > "$LOG"
cd "$RES/app" || exit 1
NEXUS_DATA="$BASE/data" "$NODE" server.js --app < "$PIPE" >> "$LOG" 2>&1 &
SERVER=$!
exec 9> "$PIPE"
unlink "$PIPE"
PORT=""
for _ in $(seq 1 150); do
  PORT="$(sed -n 's/^PRET //p' "$LOG" | head -n 1)"
  [ -n "$PORT" ] && break
  kill -0 "$SERVER" 2>/dev/null || break
  sleep 0.2
done
[ -n "$PORT" ] || stop "Nexus n'a pas pu démarrer. Détails : $LOG"
exec /usr/bin/osascript -l JavaScript "$RES/fenetre.js" "$PORT" "$RES/icone.icns"
