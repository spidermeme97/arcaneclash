// Preset di particelle come dati. I colori possono riferirsi al tema ('theme:fire0' ecc.).
// Forme procedurali (generate nello shader, nessuna texture) e rampe di colore sulla vita.

/** Forme disponibili nello shader delle particelle. */
export const SHAPES = ['glow', 'flame', 'smoke', 'spark', 'flake', 'leaf', 'star', 'ember'] as const;
export type ParticleShape = (typeof SHAPES)[number];

export interface ParticlePreset {
  count: number;
  /** additive = magia/fuoco che si illumina; normal = fumo, polvere, foglie */
  blend: 'additive' | 'normal';
  speed: [number, number];
  /** sphere = in tutte le direzioni · up = emisfero alto · cone = lungo la direzione data */
  spread: 'sphere' | 'up' | 'cone';
  coneAngle?: number;
  gravity: number;
  drag: number;
  life: [number, number];
  size: [number, number];
  /** dimensione finale relativa (crescita/rimpicciolimento) */
  sizeEnd: number;
  /** colori di nascita (uno a caso per particella) se non c'è una rampa */
  colors: string[];
  /** raggio di partenza attorno al punto */
  radius?: number;
  /** comportamento: ballistic (normale) o orbit (vortici) */
  behavior?: 'ballistic' | 'orbit';
  orbit?: { angular: [number, number]; radial: number; rise: [number, number]; height: number };
  /** forma procedurale (predefinita: glow se additive, smoke se normal) */
  shape?: ParticleShape;
  /** rampa di colore lungo la vita (tappe equidistanti), es. fuoco bianco→giallo→arancio→rosso→fumo */
  ramp?: string[];
  /** moltiplicatore di luminosità (HDR: > 1 fa fiorire il bloom) */
  glow?: number;
  /** allungamento lungo la velocità (scintille) */
  stretch?: number;
  /** rotazione (rad/s) per foglie e fiocchi */
  spin?: number;
  /** opacità massima (fumo e polvere più trasparenti) */
  opacity?: number;
  /** genera schegge di ghiaccio solide attorno al punto */
  iceShards?: number;
  /** piega l'erba: [raggio, forza, durata] */
  grassPush?: [number, number, number];
}

export const PRESETS: Record<string, ParticlePreset> = {
  'fire-burst': {
    count: 120, blend: 'additive', speed: [3, 13], spread: 'sphere', gravity: -1.5, drag: 2.6,
    life: [0.45, 1.1], size: [0.7, 1.6], sizeEnd: 0.35, colors: ['theme:fire0', 'theme:fire1', 'theme:fire2'], radius: 0.5,
    shape: 'flame', ramp: ['#fff6e0', 'theme:fire0', 'theme:fire1', 'theme:fire2', '#3a2a22'], glow: 2, opacity: 0.85, spin: 1.2,
  },
  smoke: {
    count: 34, blend: 'normal', speed: [0.8, 3], spread: 'up', gravity: -1.1, drag: 1.3,
    life: [1.8, 3.6], size: [1.4, 2.6], sizeEnd: 2.6, colors: ['#8a8078', '#6f6660', '#a29788'], radius: 1.2,
    shape: 'smoke', ramp: ['#4a3a30', '#7a7068', '#9a9088', '#b0a89e'], opacity: 0.55, spin: 0.4,
  },
  sparks: {
    count: 46, blend: 'additive', speed: [6, 17], spread: 'up', gravity: 14, drag: 0.6,
    life: [0.4, 1.1], size: [0.07, 0.13], sizeEnd: 0.5, colors: ['#fff2b0', '#ffb347'],
    shape: 'spark', ramp: ['#ffffff', '#fff2b0', '#ffb347', '#ff6a2a'], glow: 3, stretch: 0.09,
  },
  dust: {
    count: 30, blend: 'normal', speed: [1, 4], spread: 'up', gravity: 1, drag: 2,
    life: [0.9, 2.0], size: [0.7, 1.5], sizeEnd: 2.0, colors: ['#a89a84', '#8c806e'], radius: 1,
    shape: 'smoke', opacity: 0.45, spin: 0.3,
  },
  'fire-trail': {
    count: 3, blend: 'additive', speed: [0.2, 1.2], spread: 'sphere', gravity: -2, drag: 1,
    life: [0.2, 0.5], size: [0.4, 0.7], sizeEnd: 0.1, colors: ['theme:fire0', 'theme:fire1'],
    shape: 'flame', ramp: ['#ffffff', 'theme:fire0', 'theme:fire1', 'theme:fire2'], glow: 3, spin: 2,
  },
  'arcane-trail': {
    count: 2, blend: 'additive', speed: [0.1, 0.8], spread: 'sphere', gravity: 0, drag: 1,
    life: [0.25, 0.6], size: [0.18, 0.32], sizeEnd: 0.05, colors: ['theme:arcane', '#ffffff'],
    shape: 'star', glow: 3, spin: 3,
  },
  'frost-trail': {
    count: 3, blend: 'additive', speed: [0.2, 1], spread: 'sphere', gravity: 0.5, drag: 1,
    life: [0.3, 0.7], size: [0.16, 0.3], sizeEnd: 0.3, colors: ['theme:frost', '#ffffff'],
    shape: 'flake', glow: 2.2, spin: 2,
  },
  'frost-burst': {
    count: 100, blend: 'additive', speed: [2, 9], spread: 'sphere', gravity: 3, drag: 1.8,
    life: [0.6, 1.5], size: [0.15, 0.45], sizeEnd: 0.4, colors: ['theme:frost', '#ffffff', '#9fd8ff'], radius: 0.6,
    shape: 'flake', glow: 2.2, spin: 2.5, iceShards: 12, grassPush: [5, 0.8, 0.9],
  },
  'nature-burst': {
    count: 60, blend: 'additive', speed: [1, 5], spread: 'up', gravity: -0.6, drag: 1.5,
    life: [0.9, 2.0], size: [0.12, 0.28], sizeEnd: 0.1, colors: ['theme:nature', '#fff6a8', '#ffffff'], radius: 2.5,
    shape: 'star', glow: 2.5, spin: 1.5,
  },
  leaves: {
    count: 36, blend: 'normal', speed: [1, 4], spread: 'up', gravity: 1.2, drag: 2.4,
    life: [1.5, 3.0], size: [0.2, 0.34], sizeEnd: 0.9, colors: ['theme:leaves0', 'theme:leaves1'], radius: 2,
    shape: 'leaf', spin: 4, opacity: 1,
  },
  'lightning-burst': {
    count: 50, blend: 'additive', speed: [4, 13], spread: 'sphere', gravity: 6, drag: 2,
    life: [0.15, 0.5], size: [0.05, 0.1], sizeEnd: 0.3, colors: ['theme:lightning', '#ffffff'],
    shape: 'spark', glow: 3.5, stretch: 0.12,
  },
  'cast-flash': {
    count: 14, blend: 'additive', speed: [1, 4], spread: 'sphere', gravity: 0, drag: 3,
    life: [0.12, 0.32], size: [0.2, 0.4], sizeEnd: 0.1, colors: ['theme:arcane', '#ffffff'],
    shape: 'star', glow: 3, spin: 4,
  },
  vortex: {
    count: 10, blend: 'normal', speed: [0, 0], spread: 'sphere', gravity: 0, drag: 0,
    life: [1.2, 2.2], size: [0.6, 1.3], sizeEnd: 1.7, colors: ['#9a8f80', '#6f675e', '#c4b8a4'], radius: 0.5,
    behavior: 'orbit', orbit: { angular: [3, 6], radial: 0.8, rise: [2, 5], height: 9 },
    shape: 'smoke', opacity: 0.5, spin: 1.5, grassPush: [6, 1.2, 0.5],
  },
  'vortex-fire': {
    count: 6, blend: 'additive', speed: [0, 0], spread: 'sphere', gravity: 0, drag: 0,
    life: [0.6, 1.2], size: [0.5, 0.9], sizeEnd: 0.25, colors: ['theme:fire0', 'theme:fire1'], radius: 0.4,
    behavior: 'orbit', orbit: { angular: [4, 7], radial: 1.1, rise: [3, 7], height: 9 },
    shape: 'flame', ramp: ['#ffffff', 'theme:fire0', 'theme:fire1', 'theme:fire2'], glow: 3,
  },
  singularity: {
    count: 8, blend: 'additive', speed: [0, 0], spread: 'sphere', gravity: 0, drag: 0,
    life: [0.8, 1.4], size: [0.15, 0.35], sizeEnd: 0.05, colors: ['theme:arcane', '#ffffff', '#c8a0ff'], radius: 6,
    behavior: 'orbit', orbit: { angular: [2, 4], radial: -4.5, rise: [-0.3, 0.3], height: 0 },
    shape: 'spark', glow: 3, stretch: 0.15,
  },
  wind: {
    count: 4, blend: 'normal', speed: [10, 16], spread: 'cone', coneAngle: 0.35, gravity: 0, drag: 0.3,
    life: [0.4, 0.8], size: [0.25, 0.5], sizeEnd: 1.8, colors: ['#e8f2f8', '#cfe0ea'],
    shape: 'smoke', opacity: 0.35, stretch: 0.05, grassPush: [3.5, 1.1, 0.5],
  },
  'ward-hit': {
    count: 36, blend: 'additive', speed: [2, 6], spread: 'sphere', gravity: 0, drag: 2,
    life: [0.2, 0.5], size: [0.1, 0.2], sizeEnd: 0.2, colors: ['theme:arcane', '#ffffff'],
    shape: 'spark', glow: 3, stretch: 0.08,
  },
};

/** Forma effettiva di un preset. */
export function presetShape(p: ParticlePreset): ParticleShape {
  return p.shape ?? (p.blend === 'additive' ? 'glow' : 'smoke');
}

/** Campiona una rampa a tappe equidistanti (valori 0..1 per canale). Pura: usata anche nei test. */
export function sampleRamp(stops: ArrayLike<number>, offset: number, nStops: number, t: number, out: { r: number; g: number; b: number }): void {
  if (nStops <= 1) {
    out.r = stops[offset] ?? 1;
    out.g = stops[offset + 1] ?? 1;
    out.b = stops[offset + 2] ?? 1;
    return;
  }
  const x = Math.min(0.9999, Math.max(0, t)) * (nStops - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = offset + i * 3;
  const b = offset + (i + 1) * 3;
  out.r = stops[a]! + (stops[b]! - stops[a]!) * f;
  out.g = stops[a + 1]! + (stops[b + 1]! - stops[a + 1]!) * f;
  out.b = stops[a + 2]! + (stops[b + 2]! - stops[a + 2]!) * f;
}

/** Curva di opacità sulla vita: comparsa rapida, dissolvenza morbida. */
export function lifeAlpha(t: number): number {
  if (t >= 1) return 0;
  return Math.min(1, (1 - t) * 1.6) * Math.min(1, t * 12 + 0.2);
}
