// Combo: Gelo e poi Palla di fuoco sullo stesso punto = esplosione di vapore che acceca e spinge.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'combo-steam',
  name: { it: 'Vapore', en: 'Steam burst' },
  description: { it: 'Gelo, poi fuoco sullo stesso punto.', en: 'Frost, then fire on the same spot.' },
  icon: 'combo-steam',
  color: '#e8f4ff',
  slot: 10,
  cooldown: 2.5,
  school: 'fire',
  offGcd: true,
  // il vapore ustiona per qualche secondo
  auras: [{ id: 'scald', kind: 'dot', duration: 3, value: 2, tickInterval: 1 }],
  cast: { mode: 'instant' },
  aim: { kind: 'point', maxDistance: 140 },
  modes: ['sandbox', 'duel'],
  combo: { first: 'frost', then: 'fireball', windowS: 1.8, radius: 6, delayS: 0.45 },
  effects: [
    { type: 'explosion', radius: 6.5, force: 15, upward: 0.7, burn: 0, scorch: false, damage: 16, knockback: 11, vfx: 'frost-burst', smoke: true, light: 'theme:frost', shake: 0.6 },
  ],
});
