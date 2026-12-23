# Serveur de Nexus Films

Un petit programme à installer sur un VPS. Il fait deux choses :

- **Catalogue** : il garde la clé TMDB et répond à Nexus à sa place. La clé n'est plus dans l'application.
- **Profils visibles** : il garde les profils que leurs propriétaires ont choisi de montrer, pour qu'on puisse les chercher.

## Ce qu'il faut

- Un VPS sous Linux (Debian 12, Ubuntu 22.04 ou plus récent), avec un accès administrateur.
- Une adresse qui mène à ce VPS. Trois possibilités :
  - un nom de domaine à toi, par exemple `films.mondomaine.fr` (enregistrement A vers l'adresse IP du VPS) ;
  - le nom que ton hébergeur donne souvent au VPS, dans ton espace client ;
  - un nom gratuit, par exemple sur duckdns.org.
- Les ports 80 et 443 ouverts.

## Installer

Seul le dossier `serveur` est utile sur le VPS. Télécharge le projet depuis GitHub (bouton « Code », puis « Download ZIP »), décompresse-le, puis depuis ce dossier (remplace `utilisateur`, `ADRESSE_IP` et `films.mondomaine.fr`) :

```bash
scp -r serveur utilisateur@ADRESSE_IP:nexus-serveur
ssh -t utilisateur@ADRESSE_IP "sudo bash nexus-serveur/installer.sh films.mondomaine.fr"
```

Ce que fait `installer.sh` :

- il met Node et le serveur dans `/opt/nexus-films`, sans toucher au Node du système ;
- il crée un utilisateur `nexus-films` sans droits, et un service systemd du même nom, qui écoute seulement sur `127.0.0.1:8787` ;
- il garde la clé dans `/etc/nexus-films.env` (lisible par root seulement) et les profils dans `/var/lib/nexus-films` ;
- si les ports 80 et 443 sont libres, il installe Caddy pour le HTTPS.

Ce script a été essayé en simulation, pas encore sur un vrai VPS : lis-le avant de le lancer.

S'il y a déjà un site sur le VPS, il n'y touche pas et affiche les lignes à ajouter.

**La clé TMDB est fournie** dans `serveur/cle-tmdb.txt`. L'installation la range dans `/etc/nexus-films.env`, lisible par root seulement, puis efface la copie envoyée sur le VPS. Les personnes qui utilisent Nexus ne la voient jamais. Garde ce dépôt privé et ne partage pas ce fichier.

Pour vérifier, ouvre `https://films.mondomaine.fr/sante` : la page doit afficher `{"ok":true}`.

Il reste à donner l'adresse `https://films.mondomaine.fr` à la personne qui fabrique les installateurs de Nexus.

**Désinstaller** :

```bash
sudo systemctl disable --now nexus-films
sudo rm -r /opt/nexus-films /etc/nexus-films.env /etc/systemd/system/nexus-films.service
# efface aussi tous les profils publiés :
sudo rm -r /var/lib/nexus-films
```

**Mettre à jour** : refais les deux mêmes commandes. La clé, les profils et ta liste de mots interdits sont gardés.

## Relier Nexus

Dans `data/config.json` du projet, ajoute `"serveur": "https://films.mondomaine.fr"`, puis refabrique les installateurs. Ils contiendront l'adresse du serveur, et plus la clé.

## Gérer les profils

```bash
nexus() { sudo -u nexus-films env DONNEES=/var/lib/nexus-films /opt/nexus-films/node/bin/node /opt/nexus-films/serveur/gerer.mjs "$@"; }
nexus liste
nexus supprimer pseudo   # efface le profil ; la personne peut le publier de nouveau
nexus bloquer pseudo     # efface le profil et interdit ce pseudo
sudo systemctl restart nexus-films
```

## Noms uniques

Un pseudo et un nom affiché n'appartiennent qu'à une seule personne. Les majuscules, les accents, les espaces, les emojis et les lettres d'un autre alphabet qui se ressemblent ne comptent pas : si « Alex » est pris, « ALÉX » l'est aussi, mais « Alex 2 » est libre. Un nom ne peut pas non plus être le pseudo de quelqu'un d'autre. Il redevient libre quand la personne en change, redevient privée ou est supprimée.

## Censure

Les pseudos, les noms et les tags sont comparés à `mots-interdits.txt` (sur le VPS : `/opt/nexus-films/serveur/mots-interdits.txt`). Les déguisements courants sont reconnus : chiffres à la place des lettres, points, étoiles, lettres répétées. Le mode d'emploi est en haut du fichier. Après un changement :

```bash
sudo systemctl restart nexus-films
```

Les profils déjà publiés qui contiennent un mot nouvellement interdit sont cachés jusqu'à ce que la personne le change. `node essai-censure.mjs` vérifie que la liste ne bloque pas de textes innocents.

**La censure ne regarde pas les images.** Pour n'autoriser que les photos proposées par Nexus et les images de films, ajoute `IMAGES_PERSO=non` dans `/etc/nexus-films.env` : les nouvelles images personnelles sont alors ignorées.

## Réglages (`/etc/nexus-films.env`)

| Réglage | Par défaut | Rôle |
| --- | --- | --- |
| `TMDB_KEY` | | La clé TMDB |
| `DONNEES` | `/var/lib/nexus-films` | Dossier des profils |
| `RESERVE` | 1500 | Demandes qu'une personne peut faire d'un coup |
| `PAR_MINUTE` | 120 | Demandes par minute ensuite |
| `TMDB_PAR_SECONDE` | 30 | Demandes envoyées à TMDB, tout le monde compris |
| `CACHE_MO` | 128 | Mémoire pour les réponses de TMDB |
| `PROFILS_MAX` | 1000 | Nombre de profils |
| `CREATIONS_PAR_JOUR` | 5 | Nouveaux profils par connexion internet |
| `IMAGES_PERSO` | oui | `non` pour refuser les images personnelles |

## Vie privée

- Un profil est privé tant que la personne ne le rend pas visible, et « Redevenir privé » l'efface du serveur.
- Sont publiés : nom, tag, photo, bannière, et au choix films vus, liste et trophées. Jamais les notes, les dates de visionnage ni les fichiers.
- Le serveur ne note ni les visites, ni les recherches.
- Chaque profil est protégé par un code créé par Nexus, gardé dans `data/partage.json`. Si ce fichier est perdu, seul l'administrateur du VPS peut encore effacer le profil.
