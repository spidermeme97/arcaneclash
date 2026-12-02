// Tiratore: incantesimi a distanza più forti, meno vita. Debole da vicino.
import { defineClass } from '../../src/sdk';

export default defineClass({
  id: 'marksman',
  name: { it: 'Tiratore', en: 'Marksman' },
  description: {
    it: 'Fuoco, fulmine, gelo e arco da lontano: colpi più forti (+25%), ma meno vita.',
    en: 'Fire, lightning, frost and bow from afar: stronger hits (+25%), but less health.',
  },
  icon: 'lightning',
  order: 1,
  spells: ['fireball', 'lightning', 'frost', 'arc', 'ward'],
  modifiers: { maxHp: 0.85, power: 1.25, regen: 0 },
});
