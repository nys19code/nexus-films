# Dessine les coupes avec Chrome, sans ouvrir de fenêtre (à lancer dans Git Bash).
# bash outils/trophees/rendu.sh <sortie.png> <colonnes> <lignes> [ids]
S="$(cd "$(dirname "$0")" && pwd -W)"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --user-data-dir="$(cygpath -m "${TMPDIR:-/tmp}")/nexus-trophees" --allow-file-access-from-files --hide-scrollbars --no-first-run --force-device-scale-factor=1 --default-background-color=00000000 --virtual-time-budget=15000 --window-size=$(( $2*480 )),$(( $3*480 )) --screenshot="$S/$1" "file:///$S/page.html?cols=$2&ids=$4" 2>&1 | grep -iE "error|written" | grep -v "ERROR:.*\(gcm\|registration\|network\)" | head -3
