// Bufalo delle colline: grosso e lento, pascola in branco. Colpito scappa (e il branco con lui);
// se lo colpisci di nuovo poco dopo, si gira e ti carica: niente danno, ma ti fa volare.
import { defineCreature } from '../../src/sdk';

export default defineCreature({
  id: 'bison',
  name: { it: 'Bufalo delle colline', en: 'Hill bison' },
  model: 'bison',
  behavior: 'herd',
  hp: 120,
  radius: 1.1,
  height: 1.9,
  walkSpeed: 1.3,
  runSpeed: 6.5,
  chargeSpeed: 8,
  // due colpi entro ~2,5 s (la rabbia cala di 0,12 al secondo)
  angerToCharge: 1.7,
  wanderRadius: 12,
  pushable: 0.7,
  colors: { body: '#5a3a24', detail: '#3a2416', accent: '#eadfc6' },
});
