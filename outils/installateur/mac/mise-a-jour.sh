#!/bin/bash
# « Mettre à jour Nexus » : remplace l'application par la version livrée ici.
# Les films vus, la liste, le profil et la clé TMDB sont ailleurs (Bibliothèque / Application Support / Nexus Films) et ne sont jamais touchés.
RES="$(cd "$(dirname "$0")/../Resources" && pwd)"
ID="films.nexus.mac"
NAME="Nexus Films.app"
export LANG=fr_FR.UTF-8

ask() { # texte, boutons, numéro du bouton principal, icône
  /usr/bin/osascript -e 'on run a' -e 'activate' -e "display dialog (item 1 of a) with title \"Mettre à jour Nexus\" buttons {$2} default button $3 with icon $4" -e 'end run' "$1" 2>/dev/null
}
is_nexus() { [ -f "$1/Contents/Info.plist" ] && [ "$(/usr/bin/defaults read "$1/Contents/Info" CFBundleIdentifier 2>/dev/null)" = "$ID" ]; }

# Où est Nexus ? D'abord dans Applications, sinon là où il a été laissé.
APP=""
for place in "/Applications" "$HOME/Applications" "$HOME/Desktop" "$HOME/Downloads"; do
  is_nexus "$place/$NAME" && { APP="$place/$NAME"; break; }
done
if [ -z "$APP" ]; then
  while IFS= read -r found; do
    case "$found" in ""|*/.Trash/*|/private/*) continue ;; esac
    is_nexus "$found" && { APP="$found"; break; }
  done < <(/usr/bin/mdfind "kMDItemCFBundleIdentifier == '$ID'" 2>/dev/null)
fi
if [ -z "$APP" ]; then
  ask "Nexus n'est pas encore sur ce Mac. Veux-tu l'installer dans Applications ?" '"Annuler", "Installer"' 2 note | grep -q Installer || exit 0
  APP="/Applications/$NAME"
else
  ask "Mettre Nexus à jour ? Seule l'application change : tes films vus, ta liste, tes favoris, ton profil et ta clé TMDB restent en place. Si Nexus est ouvert, il va se fermer." '"Annuler", "Mettre à jour"' 2 note | grep -q "Mettre" || exit 0
fi
PLACE="$(dirname "$APP")"

# Ferme la fenêtre de ce Nexus : son serveur enregistre tout et s'arrête avec elle.
running() { /bin/ps -axo pid=,command= | while read -r pid line; do case "$line" in *osascript*"/$NAME/Contents/Resources/fenetre.js"*) echo "$pid" ;; esac; done; }
for pid in $(running); do kill "$pid" 2>/dev/null; done
for _ in $(seq 1 40); do [ -z "$(running)" ] && break; sleep 0.2; done
sleep 1

# Tout est préparé à côté, puis échangé d'un coup. Au moindre problème, l'ancienne version reste en place.
NEW="$PLACE/.nexus-nouveau-$$"; OLD="$PLACE/.nexus-ancien-$$"
swap() {
  mkdir "$NEW" || return 1
  /usr/bin/ditto -x -k --noqtn "$RES/nexus.zip" "$NEW" && is_nexus "$NEW/$NAME" || return 1
  if [ -d "$APP" ]; then mv "$APP" "$OLD" || return 1; fi
  mv "$NEW/$NAME" "$APP" || { [ -d "$OLD" ] && mv "$OLD" "$APP"; return 1; }
}
if swap 2>/dev/null; then
  /usr/bin/xattr -dr com.apple.quarantine "$APP" 2>/dev/null
  touch "$APP"
  [ -d "$OLD" ] && rm -rf "$OLD"
  rmdir "$NEW" 2>/dev/null
  ask "Nexus est à jour. Tes films vus, ta liste et ton profil sont toujours là." '"Fermer", "Ouvrir Nexus"' 2 note | grep -q Ouvrir && /usr/bin/open "$APP"
  exit 0
fi

# Le Mac a refusé (compte sans droits, ou protection des applications) : on donne la nouvelle version à glisser soi-même.
[ -d "$NEW" ] && rm -rf "$NEW"
HAND="$HOME/Downloads/Nouvelle version de Nexus"
mkdir -p "$HAND" && /usr/bin/ditto -x -k --noqtn "$RES/nexus.zip" "$HAND" || { ask "La mise à jour n'a pas marché. Ton Nexus actuel n'a pas changé." '"Fermer"' 1 caution >/dev/null; exit 1; }
/usr/bin/open "$PLACE"; /usr/bin/open "$HAND"
ask "Le Mac ne laisse pas ce programme remplacer Nexus. Fais-le à la main : glisse « Nexus Films » du dossier « Nouvelle version de Nexus » vers le dossier où se trouve Nexus, puis choisis « Remplacer ». Tes données ne risquent rien." '"D’accord"' 1 note >/dev/null
