// Ventaglio di Lame: una rete di tagli si apre nel punto mirato e ferisce tutto ciò che c'è dentro.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'blades',
  name: { it: 'Ventaglio di Lame', en: 'Fan of Blades' },
  description: { it: 'Una rete di tagli nel punto mirato: ferisce tutto ciò che c’è dentro.', en: 'A net of slashes at the aimed point: cuts everything inside.' },
  icon: 'blades',
  color: '#ff8f8f',
  slot: 15,
  cost: 2,
  cooldown: 2.2,
  school: 'arcane',
  mana: 16,
  auras: [{ id: 'bleed', kind: 'dot', duration: 3, value: 1.5, tickInterval: 1 }],
  cast: { mode: 'charge', maxCharge: 0.8 },
  aim: { kind: 'point', maxDistance: 45 },
  modes: ['sandbox', 'duel'],
  effects: [
    {
      type: 'explosion',
      radius: (c) => 3 + 1.5 * c.charge,
      force: 8,
      upward: 0.15,
      burn: 0,
      scorch: false,
      damage: (c) => 10 + 6 * c.charge,
      knockback: 2,
      vfx: 'sparks',
      smoke: false,
      light: '#ff8f8f',
      sound: 'crack',
      shake: 0.25,
      flash: 0.05,
    },
  ],
});
