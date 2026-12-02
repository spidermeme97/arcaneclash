import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'tornado',
  name: { it: 'Tornado di fuoco', en: 'Fire tornado' },
  description: { it: 'Tieni premuto e guidalo con la mira.', en: 'Hold and steer it with your aim.' },
  icon: 'tornado',
  color: '#ff9e57',
  slot: 6,
  cost: 3,
  cooldown: 2,
  school: 'fire',
  mana: 10,
  cast: { mode: 'channel', maxDuration: 6, manaPerSecond: 8 },
  aim: { kind: 'point', maxDistance: 60 },
  modes: ['sandbox', 'duel'],
  // runa: disegna una spirale con l'indice
  rune: 'spiral',
  effects: [
    { type: 'forceField', mode: 'vortex', at: 'point', follow: true, moveSpeed: 5, radius: 5, strength: 26, duration: 30, height: 12, vfx: 'vortex', vfxRate: 2.5, sound: 'vortex', dps: 7 },
    // il cuore di fuoco incendia ciò che solleva (il legno poi brucia e crolla)
    { type: 'forceField', mode: 'lift', at: 'point', follow: true, moveSpeed: 5, radius: 2.5, strength: 10, duration: 30, vfx: 'vortex-fire', vfxRate: 2, burn: 0.9 },
  ],
});
