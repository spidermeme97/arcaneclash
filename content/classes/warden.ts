// Custode: protezioni (rovi, gelo, tempo, vento; lo Scudo-incantesimo vale nel duello), rigenera la vita; colpisce meno forte.
import { defineClass } from '../../src/sdk';

export default defineClass({
  id: 'warden',
  name: { it: 'Custode', en: 'Warden' },
  description: {
    it: 'Protezioni: rovi, gelo che rallenta, tempo e vento che respinge. Più vita e la rigeneri, ma colpisci meno (−15%).',
    en: 'Protection: thorns, slowing frost, time and a pushing gust. More health that regenerates, but softer hits (−15%).',
  },
  icon: 'ward',
  order: 3,
  spells: ['ward', 'growth', 'frost', 'time', 'wind'],
  modifiers: { maxHp: 1.15, power: 0.85, regen: 2.5 },
});
