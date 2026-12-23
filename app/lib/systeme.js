// Ce qui change entre Windows et Mac.
import path from 'node:path';

export const MAC = (process.env.NEXUS_SYSTEM || process.platform) === 'darwin';

/** Le disque d'un fichier : « D:\ » sur Windows, « /Volumes/Films » ou « / » sur Mac. */
export const diskRoot = (p) => (MAC && /^\/Volumes\/[^/]+/.exec(p)?.[0]) || path.parse(p).root;
