// Petites aides partagées par le relais et les profils.
export class Refus extends Error { constructor(status, text, after) { super(text); this.status = status; this.after = after; } }
export const reglage = (nom, d) => { const n = parseInt(process.env[nom], 10); return Number.isFinite(n) ? n : d; };
