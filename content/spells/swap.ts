// Scambio: un battito e ti trovi al posto del bersaglio che stavi mirando, e lui al tuo.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'swap',
  name: { it: 'Scambio', en: 'Swap' },
  description: { it: 'Scambi di posto con l’avversario che stai mirando.', en: 'Swap places with the opponent you are aiming at.' },
  icon: 'swap',
  color: '#7dd8a6',
  slot: 17,
  cost: 1,
  cooldown: 6,
  school: 'arcane',
  mana: 12,
  cast: { mode: 'instant' },
  aim: { kind: 'ray', maxDistance: 40 },
  modes: ['sandbox', 'duel'],
  effects: [{ type: 'swap', range: 40, hitRadius: 0.7, color: '#7dd8a6' }],
});
