<p align="center"><img src="app/public/assets/icone.png" width="96" alt="Logo de Nexus Films"></p>

<h1 align="center">Nexus Films</h1>

<p align="center">Tous tes films au même endroit : Nexus te dit sur quelle appli se trouve chaque film, et l'ouvre pour toi.</p>

Nexus Films est une application pour Windows et Mac. Elle rassemble le catalogue de Netflix, Disney+, Prime Video, HBO Max et Apple TV, ainsi que les films enregistrés sur ton ordinateur ou un disque dur.

https://github.com/user-attachments/assets/fc563861-90a1-41f9-a6d0-5d7730de4c08

<p align="center"><a href="presentation/Nexus%20Films%20-%20pr%C3%A9sentation.mp4?raw=true">Télécharger la vidéo en pleine qualité</a> (Full HD, 44 Mo)</p>

<p align="center"><img src="captures/accueil.webp" width="900" alt="L'accueil de Nexus : le film à la une, les plateformes et Ma liste"></p>

## Télécharger

| Ordinateur | Tu n'as pas encore Nexus | Tu as une version avant la 1.4 |
| --- | --- | --- |
| Windows | [**Installer Nexus**](https://github.com/nys19code/nexus-films/releases/latest/download/Installer-Nexus-Windows.exe) (153 Mo) | [**Mettre à jour Nexus**](https://github.com/nys19code/nexus-films/releases/latest/download/Mise-a-jour-Nexus-Windows.exe) (2,8 Mo) |
| Mac (macOS 13.5 ou plus récent) | [**Nexus pour Mac**](https://github.com/nys19code/nexus-films/releases/latest/download/Nexus-Mac.zip) (2,6 Mo) | [**Mettre à jour Nexus**](https://github.com/nys19code/nexus-films/releases/latest/download/Mise-a-jour-Nexus-Mac.zip) (2,6 Mo) |

**Depuis la version 1.4, Nexus se met à jour tout seul :** quand une nouvelle version existe, il la propose à l'ouverture, et un clic suffit. Les films vus, la liste, les favoris, le profil et la clé TMDB sont toujours gardés.

- **Windows** : ouvre le fichier. Si « Windows a protégé votre ordinateur » s'affiche, clique sur « Informations complémentaires », puis « Exécuter quand même » : Nexus n'est pas enregistré chez Microsoft.
- **Mac** : ouvre le fichier et suis `Lisez-moi.txt`. Le Mac bloque Nexus, puis la mise à jour, à leur première ouverture : il faut les autoriser une fois. Nexus télécharge ensuite Node.js et FFmpeg, qui lit les films enregistrés sur le Mac.
- **Premier lancement** : choisis ton pseudo, tes applis et ton pays, puis colle ta clé TMDB. Elle est gratuite, et Nexus explique où la trouver.
- **Après une mise à jour**, Nexus peut demander une clé TMDB à ceux qui avaient la toute première version, où chacun n'avait pas encore la sienne.

## Ce qu'on peut faire

- **Chercher un film** et voir sur quelles applis il est disponible, dans son pays.
- **Le lancer** : Nexus ouvre la bonne plateforme, ou lit le fichier s'il est sur le disque.
- **Parcourir** par catégorie, ou n'afficher que les plateformes choisies.
- **Pour vous** : une sélection calculée sur l'ordinateur à partir des films vus, des notes, des favoris et de Ma liste.
- **Ma liste** : les films à voir plus tard ; la case « Disponible » ne garde que ceux qui sont sur ses applis.
- **Noter un film** : de 0,5 à 5 étoiles, sur sa fiche ou depuis le profil.
- **Favoris** : cinq films au plus, mis en avant sur le profil.
- **Carte de visite** : « Partager », sur le profil, crée une image à copier ou à enregistrer.
- **Profil** : films vus avec leur recherche, liste, photo, bannière, tag.
- **Letterboxd** : Nexus reprend les films vus, les étoiles et la watchlist, et prépare des fichiers pour faire le chemin inverse.
- **Trophées** : 61 coupes à gagner par nombre de films, notes données, catégorie, saga ou plateforme, dont 3 à exposer.
- **Animation au lancement** : le clap se referme et laisse place à l'accueil. Le son ou l'animation se coupent dans les réglages.
- **Mises à jour** : Nexus propose les nouvelles versions à l'ouverture, ou sur demande dans les réglages.

Les données restent sur l'ordinateur, dans le dossier `data`.

## En images

| Trouver un film | |
| --- | --- |
| ![Fiche d'un film](captures/film.webp)<br>**La fiche** montre le taux d'appréciation, dit où regarder le film et l'ouvre sur la bonne appli. | ![Films d'une plateforme](captures/parcourir.webp)<br>**Parcourir** filtre par plateforme et par genre. |
| ![Catégories](captures/categories.webp)<br>**Catégories** montre les films du moment, genre par genre. | ![Pour vous](captures/pour-vous.webp)<br>**Pour vous** propose des films d'après ceux qu'on a vus et aimés. |

| Son profil | |
| --- | --- |
| ![Profil](captures/profil.webp)<br>**Le profil** : photo, bannière, tag, cinq favoris et vitrine de trophées. | ![Films vus](captures/films-vus.webp)<br>**Les films vus**, avec la recherche, les notes et les boutons au survol. |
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
| Windows | `node outils/installateur/fabriquer.mjs` | `Installer Nexus.exe` et `Mettre à jour Nexus.exe` |
| Mac | `python outils/installateur/mac/fabriquer.py` | `Nexus pour Mac.zip` et `Mettre à jour Nexus (Mac).zip` |

Les fichiers arrivent dans `Pour mes amis/`. Tous se fabriquent depuis Windows. Ceux pour Mac demandent Python avec NumPy, et FFmpeg.

> Les installateurs ne contiennent aucune clé TMDB : chacun met la sienne au premier lancement. La fabrication s'arrête si la clé de `data/config.json` se trouve dans un fichier livré.

### Publier une nouvelle version

1. Change le numéro et les nouveautés dans `app/lib/version.json`.
2. Fabrique les quatre fichiers et copie-les dans `installateurs/`.
3. Envoie le tout sur `main`, puis une étiquette du même numéro, par exemple `v1.5`.

GitHub installe alors Nexus sur un Windows et un Mac, vérifie que la mise à jour marche et garde les données, puis met les fichiers en ligne. Nexus la propose ensuite à tout le monde.

## Organisation

| Dossier | Contenu |
| --- | --- |
| `app/server.js`, `app/lib/` | Le serveur local : catalogue, bibliothèque, lecture, trophées |
| `app/public/` | L'interface |
| `app/windows/` | La fenêtre Windows |
| `outils/installateur/` | Les installateurs et les mises à jour, pour Windows et Mac |
| `.github/workflows/publier.yml` | L'essai de la mise à jour sur un vrai Windows et un vrai Mac, puis la mise en ligne |
| `outils/icone/` | L'icône : `python outils/icone/fabriquer.py` la redessine à toutes les tailles |
| `outils/ouverture/` | Le son de l'animation du lancement : `python outils/ouverture/son.py` |
| `outils/trophees/` | Le dessin des coupes |
| `captures/` | Les images de cette page |
| `installateurs/` | Les fichiers à télécharger, rangés avec Git LFS |

Sur Mac, les fichiers MP4 et MOV sont lus directement. Les autres formats (MKV, AVI…) passent par FFmpeg, que Nexus télécharge au premier lancement.

## Crédits

Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB. Les disponibilités sont fournies par JustWatch et les liens directs par Wikidata. La fenêtre Windows utilise Microsoft Edge WebView2. Les vidéos sont lues avec [FFmpeg](https://ffmpeg.org), sous licence GPL ; la version Mac vient de [ffmpeg-static](https://github.com/eugeneware/ffmpeg-static). Les noms et logos des plateformes et des films appartiennent à leurs propriétaires.
