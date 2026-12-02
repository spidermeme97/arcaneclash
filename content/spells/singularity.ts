import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'singularity',
  name: { it: 'Singolarità', en: 'Singularity' },
  description: { it: 'Un punto che risucchia tutto, poi esplode.', en: 'A point that pulls everything in, then bursts.' },
  icon: 'singularity',
  color: '#b48cff',
  slot: 5,
  cost: 3,
  cooldown: 3,
  school: 'arcane',
  mana: 25,
  cast: { mode: 'charge', maxCharge: 1 },
  aim: { kind: 'point', maxDistance: 70 },
  modes: ['sandbox', 'duel'],
  // runa: disegna un cerchio con l'indice
  rune: 'circle',
  // gesto di movimento: Strappo (pugno tirato verso di te)
  gesture: { id: 'pull' },
  effects: [
    {
      type: 'forceField',
      mode: 'attract',
      at: 'point',
      radius: (c) => 7 + 5 * c.charge,
      strength: (c) => 22 + 14 * c.charge,
      duration: (c) => 2 + 1.5 * c.charge,
      core: 'singularity',
      vfx: 'singularity',
      vfxRate: 1.5,
      sound: 'vortex',
      // nel duello: chi resta nel risucchio si fa male, e l'esplosione finale ferisce
      dps: 4,
      endWith: [{ type: 'explosion', radius: 6, force: 22, upward: 0.3, burn: 0.2, damage: 18, vfx: 'cast-flash', light: 'theme:arcane', scorch: false, shake: 0.8 }],
    },
  ],
});
