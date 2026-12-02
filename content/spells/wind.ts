import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'wind',
  name: { it: 'Vento', en: 'Gust' },
  description: { it: 'Tieni premuto: una raffica spinge tutto davanti a te.', en: 'Hold: a gust pushes everything ahead.' },
  icon: 'wind',
  color: '#d8eef7',
  slot: 3,
  cost: 1,
  cooldown: 1.2,
  school: 'air',
  mana: 8,
  cast: { mode: 'channel', maxDuration: 2.5, manaPerSecond: 10 },
  aim: { kind: 'ray', maxDistance: 30 },
  modes: ['sandbox', 'duel'],
  // gesto di movimento: Spinta (pugno che si apre di scatto verso lo schermo)
  gesture: { id: 'thrust', holdS: 0.7 },
  effects: [
    { type: 'forceField', mode: 'push', at: 'ahead', ahead: 6, follow: true, moveSpeed: 40, radius: 9, strength: 26, duration: 10, vfx: 'wind', vfxRate: 1.5, sound: 'wind' },
  ],
});
