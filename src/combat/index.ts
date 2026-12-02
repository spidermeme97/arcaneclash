// Nucleo di combattimento: entrata unica. Puro e deterministico (vedi scripts/check-boundaries.mjs).
export * from './types';
export * from './rules';
export * from './combatant';
export * from './auras';
export * from './damage';
export * from './casting';
export * from './tick';
export * from './creatures';

// ── modulo A: nemici (aggiungi qui sotto) ──
export * from './enemyAi';
export * from './playerLife';

// ── modulo B: santuario (aggiungi qui sotto) ──
export * from './domain';

// ── modulo C: corpo a corpo (aggiungi qui sotto) ──
export * from './vigor';
export * from './melee';

// ── modulo D: segni e classi (aggiungi qui sotto) ──
export * from './chant';
export * from './breath';
export * from './vows';
export * from './environment';
export * from './loadout';

// ── grimorio (aggiungi qui sotto) ──
export * from './grimoire';
