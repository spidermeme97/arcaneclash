import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'ward',
  name: { it: 'Scudo', en: 'Ward' },
  description: { it: 'Tieni premuto: blocca proiettili e fulmini.', en: 'Hold: blocks projectiles and lightning.' },
  icon: 'ward',
  color: '#c9a8ff',
  slot: 9,
  cost: 2,
  // la ricarica parte a fine canale; ora blocca anche i danni ad area
  cooldown: 6,
  school: 'arcane',
  mana: 18,
  // si alza anche subito dopo un altro lancio: è la risposta a un colpo in arrivo
  offGcd: true,
  cast: { mode: 'channel', maxDuration: 2.5 },
  aim: { kind: 'self' },
  modes: ['sandbox', 'duel'],
  effects: [{ type: 'ward', radius: 1.35, duration: 2.5 }],
});
