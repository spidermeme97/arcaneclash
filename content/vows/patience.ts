import { defineVow } from '../../src/sdk';

export default defineVow({
  id: 'patience',
  name: { it: 'Pazienza', en: 'Patience' },
  description: {
    it: 'Se aspetti 3 secondi tra un lancio e l’altro il colpo vale +55%; se lanci di fretta vale il 15% in meno.',
    en: 'Wait 3 seconds between casts and the hit is worth +55%; cast in a hurry and it is 15% weaker.',
  },
  icon: 'vow',
  order: 2,
  patience: { waitS: 3, mult: 1.55, penalty: 0.85 },
});
