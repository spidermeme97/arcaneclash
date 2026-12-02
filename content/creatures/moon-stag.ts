// Cervo lunare: veloce e timido, scappa appena ti avvicini saltando. Un bersaglio di abilità.
import { defineCreature } from '../../src/sdk';

export default defineCreature({
  id: 'moon-stag',
  name: { it: 'Cervo lunare', en: 'Moon stag' },
  model: 'stag',
  behavior: 'skittish',
  hp: 50,
  radius: 0.75,
  height: 2.2,
  walkSpeed: 1.6,
  runSpeed: 9,
  alertRadius: 13,
  wanderRadius: 16,
  pushable: 1.2,
  hops: true,
  colors: { body: '#c8c3d9', detail: '#8e88a8', accent: '#bfe8ff' },
});
