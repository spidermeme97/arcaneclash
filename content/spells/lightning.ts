import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'lightning',
  name: { it: 'Fulmine', en: 'Lightning' },
  description: { it: 'Istantaneo e preciso.', en: 'Instant and precise.' },
  icon: 'lightning',
  color: '#9fd4ff',
  slot: 2,
  cost: 2,
  // due cariche: puoi lanciarne due di fila, poi ognuna torna in 1,6 s
  cooldown: 1.6,
  charges: 2,
  school: 'storm',
  mana: 10,
  cast: { mode: 'instant' },
  aim: { kind: 'ray', maxDistance: 90 },
  modes: ['sandbox', 'duel'],
  // runa: disegna uno zigzag a fulmine con l'indice
  rune: 'zigzag',
  // hitRadius generoso: istantaneo ma giudicato dalla vittima, online serve un po' di tolleranza
  effects: [{ type: 'beam', range: 90, force: 14, damage: 14, knockback: 4, branches: 3, hitRadius: 0.45 }],
});
