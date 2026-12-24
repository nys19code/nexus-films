#!/bin/bash
# Démarre Nexus Films sur Mac : prépare le moteur (Node.js et FFmpeg) la première fois, lance le serveur local, puis ouvre la fenêtre.
RES="$(cd "$(dirname "$0")/../Resources" && pwd)"
BASE="$HOME/Library/Application Support/Nexus Films"
ENGINE="$BASE/moteur"
LOG="$ENGINE/journal.txt"
VERSION="@VERSION@"
SITE="https://nodejs.org/dist/$VERSION"
FFVERSION="@FFVERSION@" # lit les films dont le Mac ne connaît pas le format
FFSITE="https://github.com/eugeneware/ffmpeg-static/releases/download/$FFVERSION"
PLACE="$(/usr/bin/defaults read -g AppleLocale 2>/dev/null)"; PLACE="${PLACE%%@*}"
export LANG="${PLACE:-fr_FR}.UTF-8"
mkdir -p "$BASE/data" "$ENGINE" || exit 1

ask() { # texte, boutons, numéro du bouton principal, icône
  /usr/bin/osascript -e 'on run a' -e 'activate' -e "display dialog (item 1 of a) with title \"Nexus Films\" buttons {$2} default button $3 with icon $4" -e 'end run' "$1" 2>/dev/null
}
stop() { ask "$1" '"Fermer"' 1 caution >/dev/null; exit 1; }

if [ "$(/usr/sbin/sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ]; then ARCH=arm64; SUM=@ARM64@; FFSUM=@FFMPEG_ARM64@; FPSUM=@FFPROBE_ARM64@; else ARCH=x64; SUM=@X64@; FFSUM=@FFMPEG_X64@; FPSUM=@FFPROBE_X64@; fi
wait_box() { # message affiché pendant un téléchargement
  /usr/bin/osascript -e 'activate' -e 'display dialog "Téléchargement en cours. Nexus s’ouvrira tout seul dans un instant." with title "Nexus Films" buttons {"D’accord"} default button 1 with icon note' >/dev/null 2>&1 &
  WAIT=$!
}
NODE="$ENGINE/node-$VERSION-$ARCH"
if [ ! -x "$NODE" ]; then
  ask "Bienvenue ! Pour marcher, Nexus doit télécharger deux programmes gratuits : Node.js, depuis nodejs.org, et FFmpeg, depuis github.com, qui lit tes films (environ 110 Mo en tout). C'est à faire une seule fois." '"Annuler", "Continuer"' 2 note | grep -q Continuer || exit 0
  AGREED=1
  wait_box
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

# FFmpeg : sans lui Nexus marche, mais ne lit que les fichiers que le Mac connaît déjà.
FF="$ENGINE/ffmpeg-$FFVERSION-$ARCH"
fetch() { # nom, empreinte
  /usr/bin/curl -fsSL --retry 2 --connect-timeout 20 -o "$FF/$1.gz" "$FFSITE/$1-darwin-$ARCH.gz" || return 1
  echo "$2  $FF/$1.gz" | /usr/bin/shasum -a 256 -c - >/dev/null 2>&1 || return 1
  /usr/bin/gunzip -c "$FF/$1.gz" > "$FF/$1.nouveau" && chmod 755 "$FF/$1.nouveau" && mv -f "$FF/$1.nouveau" "$FF/$1" && unlink "$FF/$1.gz"
}
if [ ! -x "$FF/ffmpeg" ] || [ ! -x "$FF/ffprobe" ]; then
  [ -n "$AGREED" ] || { ask "Pour lire tous tes films, Nexus a besoin de FFmpeg, un programme gratuit à télécharger depuis github.com (environ 50 Mo). C'est à faire une seule fois." '"Plus tard", "Continuer"' 2 note | grep -q Continuer && AGREED=1; }
  if [ -n "$AGREED" ]; then
    mkdir -p "$FF"; wait_box
    fetch ffmpeg "$FFSUM" && fetch ffprobe "$FPSUM"; GOT=$?
    kill "$WAIT" 2>/dev/null
    [ "$GOT" = 0 ] || ask "FFmpeg n'a pas pu être téléchargé. Nexus s'ouvre quand même, et réessaiera la prochaine fois." '"D’accord"' 1 caution >/dev/null
  fi
fi
export PATH="$FF:$PATH"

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
