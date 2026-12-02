// Taglio Sottile: un fendente invisibile, istantaneo e lungo. Lascia una ferita che sanguina.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'cleave',
  name: { it: 'Taglio Sottile', en: 'Fine Cut' },
  description: { it: 'Un fendente invisibile e istantaneo in linea retta. Fa sanguinare.', en: 'An invisible, instant slash in a straight line. Makes the target bleed.' },
  icon: 'cleave',
  color: '#ffd2d2',
  slot: 12,
  cost: 2,
  cooldown: 1.4,
  school: 'arcane',
  mana: 12,
  auras: [{ id: 'bleed', kind: 'dot', duration: 3, value: 1.5, tickInterval: 1 }],
  cast: { mode: 'instant' },
  aim: { kind: 'ray', maxDistance: 60 },
  modes: ['sandbox', 'duel'],
  effects: [{ type: 'beam', range: 60, force: 10, radius: 1.2, damage: 12, knockback: 2, branches: 0, hitRadius: 0.4, color: '#ffd2d2' }],
});
