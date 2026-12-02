// Tema "Notte arcana": luna fredda, stelle, nebbia blu. Gli incantesimi diventano la fonte di luce.
import { defineTheme } from '../../src/sdk';

export default defineTheme({
  id: 'arcane-night',
  name: { it: 'Notte arcana', en: 'Arcane night' },
  // la luna illumina appena: la vera luce sono gli incantesimi (spellLight) e le lucciole
  sky: { top: '#03050f', horizon: '#18244a', bottom: '#070a16', sunColor: '#d6e2ff', sunSize: 1, cloudColor: '#1d2644', cloudCover: 0.35, stars: 1, moon: true, haze: 0.55 },
  sun: { elevation: 35, azimuth: 140, color: '#8fa6ff', intensity: 0.55, shadowSoftness: 3, shadowIntensity: 0.7 },
  ambient: { sky: '#3a4a8a', ground: '#141826', intensity: 0.45, env: 0.25 },
  fog: { color: '#10172e', near: 30, far: 170 },
  palette: {
    grassBase: '#1d4a40',
    grassTip: '#5fa894',
    grassDry: '#4c5f6e',
    terrainLow: '#24493f',
    terrainHigh: '#3a5a58',
    path: '#4a4a5a',
    rock: '#5c6070',
    brick: ['#8f8aa0', '#7e7a92', '#9c97ae'],
    stone: ['#7d8296', '#6f7488', '#8b90a4'],
    wood: '#3f2f2a',
    roof: ['#3d3560', '#463c70', '#352e55'],
    bark: '#2e2622',
    leaves: ['#1f4d4a', '#2a5f5a', '#183f3d', '#356f68'],
    flowers: ['#7af0ff', '#c58cff', '#ffffff', '#7affc4', '#ff8fe8'],
    scorch: '#0a0a10',
    ice: '#c8f2ff',
    robe: ['#5a2d8c', '#e0c46a'],
    skin: '#d9b8a8',
  },
  materials: { roughness: 0.8, flatShading: false },
  post: {
    exposure: 1.05, bloomStrength: 0.45, bloomRadius: 0.35, bloomThreshold: 1.3, saturation: 1.05, contrast: 1.12, warmth: -0.25, vignette: 0.55, grain: 0.035,
    shadowTint: '#5a6aa2', highlightTint: '#8ea0c2',
  },
  vfx: { fire: ['#fff6c8', '#ff8c3a', '#d9344a'], frost: '#8ff0ff', arcane: '#c08cff', lightning: '#d4ecff', nature: '#7affc4' },
  look: { wrap: 0.5, mottle: 0.3, rim: 0.45, translucency: 0.25, grassHeight: 1, grassWind: 0.6, foliageSway: 0.6, spellLight: 2, motes: 'fireflies', moteColor: '#c8ff9a' },
});
