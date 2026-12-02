// Chiodo Risonante: pianta fino a 3 chiodi dove colpisci; il lancio successivo li fa risuonare
// ed esplodere tutti insieme, dovunque siano.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'nail',
  name: { it: 'Chiodo Risonante', en: 'Resonant Nail' },
  description: { it: 'Pianta fino a 3 chiodi; il lancio successivo li fa esplodere tutti.', en: 'Plant up to 3 nails; the next cast detonates them all.' },
  icon: 'nail',
  color: '#c9a2ff',
  slot: 19,
  cost: 2,
  cooldown: 0.6,
  school: 'arcane',
  mana: 7,
  cast: { mode: 'instant' },
  aim: { kind: 'ray', maxDistance: 80 },
  modes: ['sandbox', 'duel'],
  effects: [
    {
      type: 'nail',
      fire: [{ type: 'projectile', speed: 55, size: 0.1, radius: 0.25, trail: 'arcane-trail', color: '#c9a2ff', damage: 3, onImpact: [{ type: 'nailPlant', max: 3, ttl: 12, color: '#c9a2ff' }] }],
      onDetonate: [
        { type: 'explosion', radius: 3.2, force: 14, upward: 0.4, burn: 0, scorch: false, damage: 14, knockback: 7, vfx: 'cast-flash', light: '#c9a2ff', sound: 'boom-small', shake: 0.35 },
      ],
    },
  ],
});
