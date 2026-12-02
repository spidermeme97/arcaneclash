// Arena del duello 1v1: due punti di partenza, pilastri e coperture basse distruttibili.
import { defineWorld } from '../../src/sdk';

export default defineWorld({
  id: 'arena',
  name: { it: "L'arena", en: 'The arena' },
  seed: 'manomagia-arena-1',
  size: 160,
  terrain: { amplitude: 1.2, frequency: 0.03, octaves: 3, flatRadius: 26 },
  grass: { radius: 42, density: 6 },
  flowers: { count: 400 },
  trees: { count: 30, minRadius: 32, maxRadius: 62 },
  rocks: { count: 20 },
  structures: [{ builder: 'arena', at: [0, 0], rotation: 0, params: {} }],
  anchors: [
    { name: { it: 'Lato ovest', en: 'West side' }, at: [0, 14], lookAt: [0, 0] },
    { name: { it: 'Lato est', en: 'East side' }, at: [0, -14], lookAt: [0, 0] },
  ],
  duelSpawns: [[0, 14], [0, -14]],
  pieceBudget: 800,
});
