// Campo di allenamento: radura piana con una torre (lezione del Tempo) e un cerchio di pietre sul fondo.
import { defineWorld } from '../../src/sdk';

export default defineWorld({
  id: 'training',
  name: { it: "Campo d'addestramento", en: 'Training grounds' },
  seed: 'manomagia-training-1',
  size: 200,
  terrain: { amplitude: 2.6, frequency: 0.02, octaves: 4, flatRadius: 34 },
  grass: { radius: 48, density: 7 },
  flowers: { count: 600 },
  trees: { count: 56, minRadius: 34, maxRadius: 85 },
  rocks: { count: 26 },
  structures: [
    { builder: 'tower', at: [-22, -4], rotation: 0, params: { courses: 12, radius: 2.2 } },
    { builder: 'stone-circle', at: [0, -26], rotation: 0, params: { radius: 6, count: 9 } },
  ],
  anchors: [{ name: { it: 'Pedana', en: 'Platform' }, at: [0, 13], lookAt: [0, 0] }],
  pieceBudget: 1200,
});
