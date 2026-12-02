// Lottatore: tanta vita, incantesimi ravvicinati (spinte, onde d'urto, vortici).
import { defineClass } from '../../src/sdk';

export default defineClass({
  id: 'brawler',
  name: { it: 'Lottatore', en: 'Brawler' },
  description: {
    it: 'Vento, battito, tornado e singolarità da vicino. Molta più vita (+40%).',
    en: 'Gust, thunderclap, tornado and singularity up close. Much more health (+40%).',
  },
  icon: 'shockwave',
  order: 2,
  spells: ['wind', 'shockwave', 'tornado', 'singularity', 'ward'],
  modifiers: { maxHp: 1.4, power: 1.05, regen: 0.5 },
});
