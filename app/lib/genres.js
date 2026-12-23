// Catégories, dans l'ordre d'affichage. `slug` est aussi le nom de la tuile dans public/assets/genres/.
export const GENRES = [
  [27, 'horreur', 'Horreur'], [10749, 'romance', 'Romance'], [28, 'action', 'Action'], [12, 'aventure', 'Aventure'],
  [878, 'science-fiction', 'Science-fiction'], [35, 'comedie', 'Comédie'], [14, 'fantastique', 'Fantastique'], [53, 'thriller', 'Thriller'],
  [16, 'animation', 'Animation'], [18, 'drame', 'Drame'], [80, 'crime', 'Crime'], [9648, 'mystere', 'Mystère'], [10751, 'famille', 'Famille'],
  [10752, 'guerre', 'Guerre'], [37, 'western', 'Western'], [36, 'histoire', 'Histoire'], [10402, 'musique', 'Musique'],
  [99, 'documentaire', 'Documentaire'], [10770, 'telefilm', 'Téléfilm'],
].map(([id, slug, name]) => ({ id, slug, name }));
