// Gigante di pietra: lento e altissimo, cammina per la valle e non si cura di te. Ogni colpo forte
// gli stacca un pezzo (braccia, spalle, testa) finché crolla. Il vento non lo sposta.
import { defineCreature } from '../../src/sdk';

export default defineCreature({
  id: 'stone-giant',
  name: { it: 'Gigante di pietra', en: 'Stone giant' },
  model: 'giant',
  behavior: 'giant',
  hp: 420,
  radius: 1.5,
  height: 6.2,
  walkSpeed: 1.0,
  runSpeed: 1.0,
  wanderRadius: 18,
  pushable: 0.05,
  colors: { body: '#8a867c', detail: '#6c6960', accent: '#ffb35a' },
});
