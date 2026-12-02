// Manifest dei contenuti: carica automaticamente ogni file nelle cartelle e lo registra.
// Aggiungere un incantesimo = creare content/spells/nome.ts. Nient'altro.
// Aggiungere una combo di elementi = creare content/combos/nome.ts (un incantesimo con il campo `combo`).
// In sviluppo, modificare un file qui ricarica il contenuto al volo (hot reload) senza riavviare il gioco.
import type { ContentRegistries } from '../src/game/context';

const spells = import.meta.glob('./spells/*.ts', { eager: true, import: 'default' });
// le combo di elementi sono incantesimi nascosti (campo `combo`): stesso registro, cartella a parte
const combos = import.meta.glob('./combos/*.ts', { eager: true, import: 'default' });
const themes = import.meta.glob('./themes/*.ts', { eager: true, import: 'default' });
const worlds = import.meta.glob('./worlds/*.ts', { eager: true, import: 'default' });
const gestures = import.meta.glob('./gestures/*.ts', { eager: true, import: 'default' });
const bindings = import.meta.glob('./bindings/*.ts', { eager: true, import: 'default' });
const creatures = import.meta.glob('./creatures/*.ts', { eager: true, import: 'default' });
// modulo A: livelli di difficoltà dei maghi nemici della sandbox
const enemies = import.meta.glob('./enemies/*.ts', { eager: true, import: 'default' });

export function registerAll(r: ContentRegistries): void {
  for (const s of Object.values(spells)) r.spells.register(s);
  for (const s of Object.values(combos)) r.spells.register(s);
  for (const t of Object.values(themes)) r.themes.register(t);
  for (const w of Object.values(worlds)) r.worlds.register(w);
  for (const c of Object.values(creatures)) r.creatures.register(c);
  // ── modulo A: nemici (aggiungi qui sotto) ──
  for (const e of Object.values(enemies)) r.enemies.register(e);

  // ── modulo B: santuario (aggiungi qui sotto) ──

  // ── modulo C: corpo a corpo (aggiungi qui sotto) ──
  for (const w of Object.values(import.meta.glob('./weapons/*.ts', { eager: true, import: 'default' }))) r.weapons.register(w);

  // ── modulo D: segni e classi (aggiungi qui sotto) ──
  for (const c of Object.values(import.meta.glob('./classes/*.ts', { eager: true, import: 'default' }))) r.classes.register(c);
  for (const v of Object.values(import.meta.glob('./vows/*.ts', { eager: true, import: 'default' }))) r.vows.register(v);
  for (const list of Object.values(gestures) as unknown[][]) {
    for (const g of list) {
      if (g && typeof g === 'object' && 'states' in g) r.sequences.register(g);
      else r.poses.register(g);
    }
  }
  for (const [path, b] of Object.entries(bindings)) {
    if (path.includes('/kbm.')) r.kbmBindings.register(b);
    else r.handBindings.register(b);
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __manomagiaRegistries: ContentRegistries | undefined;
}

if (import.meta.hot) {
  import.meta.hot.accept();
  if (globalThis.__manomagiaRegistries) {
    registerAll(globalThis.__manomagiaRegistries);
    console.info('[content] contenuti ricaricati');
  }
}
