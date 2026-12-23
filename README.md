<p align="center"><img src="app/public/assets/icone.png" width="96" alt="Logo de Nexus Films"></p>

<h1 align="center">Nexus Films</h1>

<p align="center">Tous tes films au même endroit : Nexus te dit sur quelle appli se trouve chaque film, et l'ouvre pour toi.</p>

Nexus Films est une application pour Windows et Mac. Elle rassemble le catalogue de Netflix, Disney+, Prime Video, HBO Max et Apple TV, ainsi que les films enregistrés sur ton ordinateur ou un disque dur.

## Ce qu'on peut faire

- **Chercher un film** et voir sur quelles applis il est disponible, dans son pays.
- **Le lancer** : Nexus ouvre la bonne plateforme, ou lit le fichier s'il est sur le disque.
- **Parcourir** par catégorie, ou n'afficher que les plateformes choisies.
- **Pour vous** : une sélection calculée sur l'ordinateur à partir des films vus et de Ma liste.
- **Profil** : films vus, liste, photo, bannière, tag, et reprise de ses films depuis Letterboxd.
- **Trophées** : 56 coupes à gagner par nombre de films, catégorie, saga ou plateforme, dont 3 à exposer.
- **Autres profils** : chercher quelqu'un et voir ses films, sa liste et ses trophées, s'il a rendu son profil visible (demande le serveur).

Les données restent sur l'ordinateur, dans le dossier `data`, sauf le profil si la personne choisit de le rendre visible.

## Lancer le projet sur Windows

Il faut [Node.js](https://nodejs.org) (version 26 utilisée ici) et, pour lire tous les formats vidéo, [FFmpeg](https://ffmpeg.org).

1. Fabrique la fenêtre avec `app\windows\compiler.cmd`. Le compilateur est déjà dans Windows.
2. Ouvre `Nexus Films.exe`, qui vient d'apparaître à la racine du projet.
3. Dans Réglages, rubrique Catalogue, colle ta clé TMDB. Elle est gratuite sur [themoviedb.org](https://www.themoviedb.org/settings/api).

Pour travailler sur l'interface dans un navigateur : `node app/server.js`, puis http://localhost:4810.

## Fabriquer les installateurs

| Système | Commande | Résultat |
| --- | --- | --- |
| Windows | `node outils/installateur/fabriquer.mjs` | `Pour mes amis/Installer Nexus.exe` |
| Mac | `python outils/installateur/mac/fabriquer.py` | `Pour mes amis/Nexus pour Mac.zip` |

Les deux se fabriquent depuis Windows. Celui pour Mac demande Python avec NumPy, et FFmpeg.

> **Attention :** les installateurs contiennent la clé TMDB de `data/config.json`, sauf si l'adresse d'un serveur Nexus y est indiquée (`"serveur"`). C'est pour ça qu'ils ne sont pas dans ce dépôt. Donne-les seulement à des personnes de confiance.

## Organisation

| Dossier | Contenu |
| --- | --- |
| `app/server.js`, `app/lib/` | Le serveur local : catalogue, bibliothèque, lecture, trophées |
| `app/public/` | L'interface |
| `app/windows/` | La fenêtre Windows |
| `outils/installateur/` | Les installateurs Windows et Mac |
| `outils/trophees/` | Le dessin des coupes |

Sur Mac, les fichiers MP4 et MOV sont lus dans Nexus ; les autres s'ouvrent avec un autre lecteur, comme VLC.

## Crédits

Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. Les disponibilités sont fournies par JustWatch et les liens directs par Wikidata. La fenêtre Windows utilise Microsoft Edge WebView2. Les noms et logos des plateformes et des films appartiennent à leurs propriétaires.

## Serveur (facultatif)

Le dossier `serveur/` contient un petit serveur pour un VPS : il garde la clé TMDB à la place de l'application, et les profils que les gens choisissent de rendre visibles. Voir [serveur/LISEZ-MOI.md](serveur/LISEZ-MOI.md).

> **Ce dépôt doit rester privé :** `serveur/cle-tmdb.txt` contient la clé TMDB. Avant de le rendre public, il faut changer de clé, car l'ancienne resterait dans l'historique.
