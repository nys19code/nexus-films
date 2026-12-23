#!/usr/bin/env bash
# Installe ou met à jour le serveur de Nexus Films sur un VPS Linux.
#   sudo bash installer.sh films.exemple.fr
# Ne touche pas aux sites déjà présents : si un serveur web tourne, il affiche seulement les lignes à y ajouter.
set -euo pipefail

VERSION=v26.15.1 # empreintes publiées sur https://nodejs.org/dist/v26.15.1/SHASUMS256.txt
SUM_X64=1866b4e5a0116e006cdffd40c32980429760613406df18fa5e8900efd0a662cd
SUM_ARM64=445cbe20f8dd106dabd470c81bcb0f7758684dac81dc2b68dffcb8af6de927b5
R="${RACINE:-}" # seulement pour les essais
ICI="$(cd "$(dirname "$0")" && pwd)"
OPT="$R/opt/nexus-films" CONF="$R/etc/nexus-films.env" UNIT="$R/etc/systemd/system/nexus-films.service" CADDY="$R/etc/caddy/Caddyfile"
dire() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() { printf '\nArrêt : %s\n' "$*" >&2; exit 1; }

DOMAINE="${1:-}"
[[ "$DOMAINE" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]] || stop "donne l'adresse du serveur, par exemple : sudo bash installer.sh films.exemple.fr"
[ "$(id -u)" = 0 ] || stop "lance la commande avec sudo."
command -v systemctl >/dev/null || stop "ce système n'utilise pas systemd."
command -v curl >/dev/null || stop "il manque curl. Sur Debian ou Ubuntu : sudo apt install curl"

dire "1/5  Moteur Node $VERSION"
if [ "$("$OPT/node/bin/node" -v 2>/dev/null || true)" != "$VERSION" ]; then
  case "$(uname -m)" in x86_64) ARCH=x64 SUM=$SUM_X64 ;; aarch64|arm64) ARCH=arm64 SUM=$SUM_ARM64 ;; *) stop "processeur non pris en charge : $(uname -m)" ;; esac
  TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
  curl -fsSL --retry 3 -o "$TMP/node.tar.gz" "https://nodejs.org/dist/$VERSION/node-$VERSION-linux-$ARCH.tar.gz"
  echo "$SUM  $TMP/node.tar.gz" | sha256sum -c --quiet - || stop "le fichier téléchargé n'est pas le bon."
  mkdir -p "$OPT/node.nouveau"
  tar -xzf "$TMP/node.tar.gz" -C "$OPT/node.nouveau" --strip-components=1 --no-same-owner
  "$OPT/node.nouveau/bin/node" -v >/dev/null || stop "Node ne démarre pas ici : ce Linux est sans doute trop ancien."
  rm -rf "$OPT/node"; mv "$OPT/node.nouveau" "$OPT/node"
fi

dire "2/5  Fichiers du serveur"
id nexus-films >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin nexus-films
mkdir -p "$OPT/serveur"
for f in serveur commun relais profils censure gerer; do install -m 644 "$ICI/$f.mjs" "$OPT/serveur/$f.mjs"; done
if [ -f "$OPT/serveur/mots-interdits.txt" ] && ! cmp -s "$ICI/mots-interdits.txt" "$OPT/serveur/mots-interdits.txt"; then
  install -m 644 "$ICI/mots-interdits.txt" "$OPT/serveur/mots-interdits.nouveau.txt"
  echo "Ta liste de mots interdits est gardée. La nouvelle est à côté : mots-interdits.nouveau.txt"
else install -m 644 "$ICI/mots-interdits.txt" "$OPT/serveur/mots-interdits.txt"; fi

dire "3/5  Clé TMDB"
if [ -f "$CONF" ]; then echo "Déjà enregistrée dans $CONF."; else
  if [ -s "$ICI/cle-tmdb.txt" ]; then CLE="$(cat "$ICI/cle-tmdb.txt")"; echo "Clé fournie avec le projet."
  else read -rsp "Colle ta clé TMDB puis appuie sur Entrée (elle ne s'affiche pas) : " CLE; echo; fi
  CLE="$(printf %s "$CLE" | tr -d '[:space:]')"
  [[ "$CLE" =~ ^[0-9a-f]{32}$ || "$CLE" =~ ^eyJ[A-Za-z0-9_.-]{60,}$ ]] || stop "cette clé n'a pas le bon format."
  mkdir -p "$(dirname "$CONF")"
  ( umask 077; printf 'TMDB_KEY=%s\nDONNEES=/var/lib/nexus-films\nPORT=8787\n' "$CLE" > "$CONF" )
  unset CLE
fi
chmod 600 "$CONF"
# La clé ne reste qu'à un seul endroit, lisible par root seulement.
if [ -f "$ICI/cle-tmdb.txt" ]; then rm -f "$ICI/cle-tmdb.txt"; echo "Copie de la clé effacée du dossier d'installation."; fi

dire "4/5  Démarrage automatique"
mkdir -p "$(dirname "$UNIT")"
cat > "$UNIT" <<'FIN'
[Unit]
Description=Serveur de Nexus Films
After=network-online.target
Wants=network-online.target

[Service]
User=nexus-films
EnvironmentFile=/etc/nexus-films.env
ExecStart=/opt/nexus-films/node/bin/node /opt/nexus-films/serveur/serveur.mjs
Restart=on-failure
RestartSec=3
StateDirectory=nexus-films
StateDirectoryMode=0700
MemoryMax=512M
NoNewPrivileges=yes
CapabilityBoundingSet=
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictSUIDSGID=yes
LockPersonality=yes
UMask=0077

[Install]
WantedBy=multi-user.target
FIN
systemctl daemon-reload
systemctl enable nexus-films >/dev/null 2>&1
systemctl restart nexus-films
for _ in 1 2 3 4 5 6 7 8 9 10; do curl -fsS -m 2 http://127.0.0.1:8787/sante >/dev/null 2>&1 && PRET=1 && break; sleep 1; done
[ "${PRET:-}" = 1 ] || stop "le serveur ne démarre pas. Regarde : sudo journalctl -u nexus-films -n 30"
echo "Le serveur tourne."

dire "5/5  Adresse sécurisée https://$DOMAINE"
BLOC="$DOMAINE {
	reverse_proxy 127.0.0.1:8787
}"
PRIS="$(ss -ltnH '( sport = :80 or sport = :443 )' 2>/dev/null || true)"
if [ -f "$CADDY" ] && grep -qF "$DOMAINE {" "$CADDY"; then echo "Caddy connaît déjà cette adresse."
elif systemctl is-active --quiet caddy && [ -f "$CADDY" ]; then
  echo "Caddy est déjà là. Ajoute ces lignes à la fin de $CADDY, puis : sudo systemctl reload caddy"; printf '\n%s\n' "$BLOC"; exit 0
elif [ -n "$PRIS" ]; then
  cat <<FIN
Un serveur web tourne déjà ici. Je n'y touche pas. Avec nginx, crée /etc/nginx/conf.d/nexus-films.conf avec :

server {
    listen 80;
    server_name $DOMAINE;
    access_log off;
    client_max_body_size 4m;
    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_set_header X-Forwarded-For \$remote_addr;
    }
}

Puis : sudo nginx -t && sudo systemctl reload nginx && sudo certbot --nginx -d $DOMAINE
FIN
  exit 0
elif command -v apt-get >/dev/null; then
  apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq caddy >/dev/null || stop "Caddy ne s'installe pas. Voir https://caddyserver.com/docs/install"
  [ -f "$CADDY" ] && cp -p "$CADDY" "$CADDY.avant-nexus"
  printf '%s\n' "$BLOC" > "$CADDY"
  systemctl enable caddy >/dev/null 2>&1; systemctl restart caddy
else stop "installe Caddy (https://caddyserver.com/docs/install), puis relance cette commande."; fi

for _ in $(seq 1 20); do curl -fsS -m 5 "https://$DOMAINE/sante" >/dev/null 2>&1 && { dire "C'est prêt : https://$DOMAINE"; exit 0; }; sleep 3; done
stop "https://$DOMAINE ne répond pas encore. Vérifie que cette adresse mène bien à ce VPS et que les ports 80 et 443 sont ouverts, puis relance la commande."
