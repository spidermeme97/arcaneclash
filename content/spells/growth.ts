import { defineSpell } from '../../src/sdk';

export default defineSpell({
  id: 'growth',
  name: { it: 'Crescita', en: 'Growth' },
  description: { it: 'Fa ricrescere erba e fiori; carica al massimo per un albero.', en: 'Regrows grass and flowers; full charge grows a tree.' },
  icon: 'growth',
  color: '#8ee07a',
  slot: 7,
  cost: 1,
  cooldown: 0.6,
  school: 'nature',
  mana: 8,
  cast: { mode: 'charge', maxCharge: 1 },
  aim: { kind: 'point', maxDistance: 60 },
  modes: ['sandbox'],
  // gesto di movimento: Alzata (palmo in su che sale)
  gesture: { id: 'rise' },
  effects: [{ type: 'regrow', radius: (c) => 3 + 4 * c.charge, flowers: 80, tree: true }],
});
