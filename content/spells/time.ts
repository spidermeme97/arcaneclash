import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'time',
  name: { it: 'Tempo', en: 'Time' },
  description: { it: 'Tieni premuto per riavvolgere ciò che hai distrutto.', en: 'Hold to rewind what you destroyed.' },
  icon: 'time',
  color: '#ffe08a',
  slot: 8,
  cost: 1,
  cooldown: 0.5,
  school: 'time',
  cast: { mode: 'channel', maxDuration: 8, manaPerSecond: 6 },
  aim: { kind: 'self' },
  modes: ['sandbox'],
  effects: [{ type: 'rewind' }],
});
