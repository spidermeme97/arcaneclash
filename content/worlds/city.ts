// La città (stile fantasy): piazza lastricata con fontana, palazzi a più piani, torre dell'orologio,
// mercato, colonnato e acquedotto. Cosa c'è e dove; l'aspetto lo decide il tema.
import { defineWorld } from '../../src/sdk';

export default defineWorld({
  id: 'city',
  name: { it: 'La città', en: 'The town' },
  sandbox: {
    order: 2,
    description: {
      it: 'Una piazza lastricata tra palazzi a più piani, la torre dell’orologio, il mercato e l’acquedotto.',
      en: 'A paved square among tall houses, the clock tower, the market and the aqueduct.',
    },
  },
  seed: 'manomagia-city-1',
  size: 200,
  terrain: { amplitude: 0.8, frequency: 0.02, octaves: 3, flatRadius: 60 },
  grass: { radius: 80, density: 0 },
  flowers: { count: 0 },
  trees: { count: 36, minRadius: 56, maxRadius: 92 },
  rocks: { count: 8 },
  paved: { radius: 46 },
  structures: [
    { builder: 'fountain', at: [0, 0], rotation: 0, params: {} },
    { builder: 'clock-tower', at: [0, -24], rotation: 0, params: {} },
    // palazzi attorno alla piazza, con la facciata verso il centro
    { builder: 'townhouse', at: [-15, -9], rotation: 90, params: { floors: 3 } },
    { builder: 'townhouse', at: [-15, 6], rotation: 90, params: { floors: 4, width: 7 } },
    { builder: 'townhouse', at: [15, -9], rotation: -90, params: { floors: 4 } },
    { builder: 'townhouse', at: [15, 6], rotation: -90, params: { floors: 3, width: 7 } },
    { builder: 'townhouse', at: [-11, -27], rotation: 0, params: { floors: 3, width: 5.6 } },
    { builder: 'townhouse', at: [11, -27], rotation: 0, params: { floors: 2 } },
    { builder: 'market-stalls', at: [9, 14], rotation: 0, params: { count: 3 } },
    { builder: 'lampposts', at: [-8, 13], rotation: 0, params: { count: 3, spacing: 6 } },
    { builder: 'colonnade', at: [27, -2], rotation: 90, params: { count: 6 } },
    { builder: 'aqueduct', at: [-4, -46], rotation: 0, params: { arches: 6 } },
  ],
  anchors: [
    { name: { it: 'La piazza', en: 'The square' }, at: [0, 20], lookAt: [0, -4] },
    { name: { it: 'La torre', en: 'The tower' }, at: [7, -12], lookAt: [0, -24] },
    { name: { it: 'Il mercato', en: 'The market' }, at: [18, 22], lookAt: [8, 12] },
    { name: { it: 'L’acquedotto', en: 'The aqueduct' }, at: [-4, -34], lookAt: [-4, -46] },
  ],
  pieceBudget: 4200,
});
