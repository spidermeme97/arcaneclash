// Sfera Cremisi: l'opposto della Singolarità. Una sfera compressa che trapassa l'aria e scoppia respingendo tutto.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'crimson',
  name: { it: 'Sfera Cremisi', en: 'Crimson Sphere' },
  description: { it: 'Carica e scaglia una sfera che respinge tutto con violenza.', en: 'Charge and hurl a sphere that blasts everything away.' },
  icon: 'crimson',
  color: '#ff3b4e',
  slot: 10,
  cost: 3,
  cooldown: 3,
  school: 'arcane',
  mana: 24,
  cast: { mode: 'charge', maxCharge: 1.2, minCharge: 0.25 },
  aim: { kind: 'ray', maxDistance: 120 },
  modes: ['sandbox', 'duel'],
  effects: [
    {
      type: 'projectile',
      speed: (c) => 38 + 20 * c.charge,
      size: (c) => 0.22 + 0.2 * c.charge,
      trail: 'fire-trail',
      color: '#ff3b4e',
      sound: 'whoosh',
      onImpact: [
        {
          type: 'explosion',
          radius: (c) => 3 + 3 * c.charge,
          force: (c) => 20 + 16 * c.charge,
          upward: 0.25,
          damage: (c) => 12 + 18 * c.charge,
          knockback: 18,
          burn: 0.1,
          scorch: false,
          vfx: 'cast-flash',
          light: '#ff3b4e',
          shake: (c) => 0.4 + 0.5 * c.charge,
        },
      ],
    },
  ],
});
