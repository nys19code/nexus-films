<p align="center"><img src="app/public/assets/icone.png" width="96" alt="Logo de Nexus Films"></p>

<h1 align="center">Nexus Films</h1>

<p align="center">Tous tes films au même endroit : Nexus te dit sur quelle appli se trouve chaque film, et l'ouvre pour toi.</p>

Nexus Films est une application pour Windows et Mac. Elle rassemble le catalogue de Netflix, Disney+, Prime Video, HBO Max et Apple TV, ainsi que les films enregistrés sur ton ordinateur ou un disque dur.

https://github.com/user-attachments/assets/12198ee4-e6e3-429f-b2ae-0e51d099241e

<p align="center"><a href="presentation/Nexus%20Films%20-%20pr%C3%A9sentation.mp4?raw=true">Télécharger la vidéo en pleine qualité</a> (Full HD, 44 Mo)</p>

<p align="center"><img src="captures/accueil.webp" width="900" alt="L'accueil de Nexus : le film à la une, les plateformes et Ma liste"></p>

## Télécharger

| Ordinateur | Fichier |
| --- | --- |
| Windows | [**Installer Nexus.exe**](installateurs/Installer%20Nexus.exe?raw=true) (153 Mo) |
| Mac (macOS 13.5 ou plus récent) | [**Nexus pour Mac.zip**](installateurs/Nexus%20pour%20Mac.zip?raw=true) (2,5 Mo) |

- **Windows** : ouvre le fichier. Si « Windows a protégé votre ordinateur » s'affiche, clique sur « Informations complémentaires », puis « Exécuter quand même » : Nexus n'est pas enregistré chez Microsoft.
- **Mac** : ouvre le fichier et suis `Lisez-moi.txt`. Le Mac bloque Nexus à la première ouverture, il faut l'autoriser une fois.
- **Premier lancement** : choisis ton pseudo, tes applis et ton pays, puis colle ta clé TMDB. Elle est gratuite, et Nexus explique où la trouver.
- **Déjà une ancienne version ?** Installe celle-ci par-dessus : les films vus, la liste et le profil sont gardés.

## Ce qu'on peut faire

- **Chercher un film** et voir sur quelles applis il est disponible, dans son pays.
- **Le lancer** : Nexus ouvre la bonne plateforme, ou lit le fichier s'il est sur le disque.
- **Parcourir** par catégorie, ou n'afficher que les plateformes choisies.
- **Pour vous** : une sélection calculée sur l'ordinateur à partir des films vus, likés et favoris, et de Ma liste.
- **Likés et favoris** : un cœur pour les films aimés, une étoile pour cinq favoris au plus, tous deux sur le profil.
- **Carte de visite** : « Partager », sur le profil, crée une image à copier ou à enregistrer.
- **Profil** : films vus, liste, photo, bannière, tag, et reprise de ses films depuis Letterboxd.
- **Trophées** : 56 coupes à gagner par nombre de films, catégorie, saga ou plateforme, dont 3 à exposer.

Les données restent sur l'ordinateur, dans le dossier `data`.

## En images

| Trouver un film | |
| --- | --- |
| ![Fiche d'un film](captures/film.webp)<br>**La fiche** montre le taux d'appréciation, dit où regarder le film et l'ouvre sur la bonne appli. | ![Films d'une plateforme](captures/parcourir.webp)<br>**Parcourir** filtre par plateforme et par genre. |
| ![Catégories](captures/categories.webp)<br>**Catégories** montre les films du moment, genre par genre. | ![Pour vous](captures/pour-vous.webp)<br>**Pour vous** propose des films d'après ceux qu'on a vus et aimés. |

| Son profil | |
| --- | --- |
| ![Profil](captures/profil.webp)<br>**Le profil** : photo, bannière, tag, cinq favoris et vitrine de trophées. | ![Films likés](captures/likes.webp)<br>**Les likés**, avec les boutons vu, cœur, liste et étoile au survol. |
| ![Trophées](captures/trophees.webp)<br>**Les trophées** et la progression vers chacun. | ![Carte de visite](captures/carte-de-visite.webp)<br>**La carte de visite** à envoyer à ses amis. |

| Premier lancement | |
| --- | --- |
| ![Étape 1 : pseudo, applis et pays](captures/bienvenue.webp)<br>**Étape 1** : pseudo, applis et pays. | ![Étape 2 : clé TMDB](captures/cle.webp)<br>**Étape 2** : sa propre clé TMDB, gratuite. |

Les captures montrent un profil inventé.

## Lancer le projet sur Windows

Il faut [Node.js](https://nodejs.org) (version 26 utilisée ici) et, pour lire tous les formats vidéo, [FFmpeg](https://ffmpeg.org).

1. Fabrique la fenêtre avec `app\windows\compiler.cmd`. Le compilateur est déjà dans Windows.
2. Ouvre `Nexus Films.exe`, qui vient d'apparaître à la racine du projet.
3. Au premier lancement, choisis ton pseudo, puis colle ta clé TMDB. Elle est gratuite sur [themoviedb.org](https://www.themoviedb.org/settings/api).

Pour travailler sur l'interface dans un navigateur : `node app/server.js`, puis http://localhost:4810.

## Fabriquer les installateurs

| Système | Commande | Résultat |
| --- | --- | --- |
| Windows | `node outils/installateur/fabriquer.mjs` | `Pour mes amis/Installer Nexus.exe` |
| Mac | `python outils/installateur/mac/fabriquer.py` | `Pour mes amis/Nexus pour Mac.zip` |

Pour les publier, copie-les ensuite dans `installateurs/`. Les deux se fabriquent depuis Windows. Celui pour Mac demande Python avec NumPy, et FFmpeg.

> Les installateurs ne contiennent aucune clé TMDB : chacun met la sienne au premier lancement. La fabrication s'arrête si la clé de `data/config.json` se trouve dans un fichier livré.

## Organisation

| Dossier | Contenu |
| --- | --- |
| `app/server.js`, `app/lib/` | Le serveur local : catalogue, bibliothèque, lecture, trophées |
| `app/public/` | L'interface |
| `app/windows/` | La fenêtre Windows |
| `outils/installateur/` | Les installateurs Windows et Mac |
| `outils/trophees/` | Le dessin des coupes |
| `captures/` | Les images de cette page |
| `installateurs/` | Les fichiers à télécharger, rangés avec Git LFS |

Sur Mac, les fichiers MP4 et MOV sont lus dans Nexus ; les autres s'ouvrent avec un autre lecteur, comme VLC.

## Crédits

Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. Les disponibilités sont fournies par JustWatch et les liens directs par Wikidata. La fenêtre Windows utilise Microsoft Edge WebView2. Les noms et logos des plateformes et des films appartiennent à leurs propriétaires.

> **Ce dépôt doit rester privé :** son historique contient une clé TMDB.
