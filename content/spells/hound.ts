// Segugio d'Ombra: un'ombra che corre a terra, insegue il bersaglio più vicino e morde.
import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'hound',
  name: { it: 'Segugio d’Ombra', en: 'Shadow Hound' },
  description: { it: 'Un’ombra corre a terra, insegue il bersaglio e lo morde rallentandolo.', en: 'A shadow runs along the ground, hunts the target and bites, slowing it.' },
  icon: 'hound',
  color: '#8c6bff',
  slot: 18,
  cost: 2,
  cooldown: 4,
  school: 'arcane',
  mana: 16,
  auras: [{ id: 'bitten', kind: 'slow', duration: 2, value: 0.3 }],
  cast: { mode: 'instant' },
  aim: { kind: 'ray', maxDistance: 60 },
  modes: ['sandbox', 'duel'],
  effects: [
    {
      type: 'projectile',
      speed: 11,
      size: 0.32,
      radius: 0.45,
      homing: 2.6,
      homingRange: 45,
      hug: 0.6,
      maxDistance: 70,
      trail: 'arcane-trail',
      color: '#8c6bff',
      sound: 'whoosh',
      onImpact: [
        { type: 'explosion', radius: 2, force: 8, upward: 0.3, burn: 0, scorch: false, damage: 13, knockback: 4, vfx: 'cast-flash', smoke: true, light: '#8c6bff', sound: 'boom-small', shake: 0.2 },
      ],
    },
  ],
});
