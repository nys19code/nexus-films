// Petits fichiers JSON sur disque, écrits de façon atomique.
import fs from 'node:fs';
import path from 'node:path';

const stores = new Set();

export class JsonStore {
  constructor(file, defaults) {
    this.file = file;
    this.timer = null;
    let saved = {};
    try {
      saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      // Fichier abîmé : on le garde de côté au lieu de l'écraser.
      if (e.code !== 'ENOENT') { try { fs.copyFileSync(file, file + '.abime'); } catch { /* rien à garder */ } }
    }
    this.data = { ...structuredClone(defaults), ...saved };
    stores.add(this);
  }
  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 300);
  }
  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 1));
    fs.renameSync(tmp, this.file);
  }
}

export function flushAll() {
  for (const s of stores) if (s.timer) { try { s.flush(); } catch { /* arrêt en cours */ } }
}
