import { z } from 'zod';
import { PersistentStore } from '../kernel/storage';

const calibrationSchema = z.object({
  handSize: z.number(),
  boxMin: z.tuple([z.number(), z.number()]),
  boxMax: z.tuple([z.number(), z.number()]),
  pinchClose: z.number(),
});

/**
 * Profilo mani di una webcam: calibrazione in uso, etichette destra/sinistra invertite (alcune webcam
 * specchiano l'immagine) e storico delle calibrazioni, per capire nel tempo cosa funziona con ogni webcam.
 */
export const handProfileSchema = z.object({
  calibration: calibrationSchema,
  labelsFlipped: z.boolean(),
  history: z.array(calibrationSchema.extend({ at: z.string() })),
  /** ultime condizioni viste: frequenza reale della webcam e luminosità (0..1) */
  cameraHz: z.number().optional(),
  light: z.number().optional(),
  updatedAt: z.string(),
});
export type HandProfile = z.infer<typeof handProfileSchema>;

export const settingsSchema = z.object({
  language: z.enum(['it', 'en']),
  inputMode: z.enum(['kbm', 'hands']),
  theme: z.string(),
  quality: z.enum(['low', 'medium', 'high']),
  dominantHand: z.enum(['Right', 'Left']),
  /**
   * free = mani libere: ogni mano lancia (pizzico/pugno) e para (spinta del palmo);
   * shield = classica: la mano libera fa solo lo scudo a pugno; spells = vecchio nome di free.
   */
  offHandMode: z.enum(['free', 'spells', 'shield']),
  mouseSensitivity: z.number().min(0.1).max(5),
  fov: z.number().min(55).max(100),
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
  reduceFlashes: z.boolean(),
  cameraShake: z.boolean(),
  showWebcam: z.boolean(),
  /** esposizione della webcam: fissa (tempo di posa corto, niente rallentamenti al buio) o automatica */
  webcamExposure: z.enum(['auto', 'fixed']),
  /** (prova) la testa muove la visuale: girala oltre la zona morta e la visuale ruota da quella parte */
  headLook: z.boolean().default(false),
  /** (prova) muovere le braccia come quando si corre fa correre in avanti */
  armRun: z.boolean().default(false),
  /** velocità della visuale con la testa (moltiplicatore) */
  headLookSpeed: z.number().min(0.2).max(3).default(1),
  /** (prova) anche gli occhi muovono la visuale, insieme alla testa */
  eyeLook: z.boolean().default(true),
  /** le mani perse si cercano attorno ai polsi visti dal corpo (Pose Landmarker): più robuste, un po' più di calcolo */
  handRescue: z.boolean().default(true),
  /** zona morta della testa in gradi: sotto questo angolo la visuale non si muove */
  headDeadZone: z.number().min(2).max(20).default(7),
  // ── modulo A: nemici (aggiungi qui sotto) ──
  /** maghi nemici nella sandbox: 'none' oppure l'id di un profilo (content/enemies: easy, medium, hard) */
  sandboxEnemies: z.string(),

  // ── modulo B: santuario (aggiungi qui sotto) ──

  // ── modulo C: corpo a corpo (aggiungi qui sotto) ──

  // ── modulo D: segni e classi (aggiungi qui sotto) ──
  /** classe scelta per la sandbox (id di content/classes) */
  playerClass: z.string(),
  playerVow: z.string().default('none'),
  /** grimorio: magie principali e secondarie portate in partita (id di content/spells) */
  grimoire: z.object({ main: z.array(z.string()).max(8), side: z.array(z.string()).max(8) }).default({ main: [], side: [] }),
  showStats: z.boolean(),
  playerName: z.string().max(16),
  /** ultimo luogo scelto per la sandbox */
  sandboxWorld: z.string(),
  /** ultima calibrazione (anche di webcam senza profilo: vale come punto di partenza) */
  calibration: calibrationSchema.nullable(),
  /** profili mani per webcam (chiave = nome della webcam) */
  handProfiles: z.record(z.string(), handProfileSchema),
});
export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  language: 'it',
  inputMode: 'kbm',
  theme: 'golden-hour',
  quality: 'medium',
  dominantHand: 'Right',
  offHandMode: 'free',
  mouseSensitivity: 1,
  fov: 75,
  volume: 0.8,
  muted: false,
  reduceFlashes: false,
  cameraShake: true,
  showWebcam: true,
  webcamExposure: 'fixed',
  headLook: false,
  armRun: false,
  headLookSpeed: 1,
  eyeLook: true,
  handRescue: true,
  headDeadZone: 7,
  // ── modulo A: nemici (aggiungi qui sotto) ──
  sandboxEnemies: 'none',

  // ── modulo B: santuario (aggiungi qui sotto) ──

  // ── modulo C: corpo a corpo (aggiungi qui sotto) ──

  // ── modulo D: segni e classi (aggiungi qui sotto) ──
  playerClass: 'free',
  playerVow: 'none',
  grimoire: { main: ['fireball', 'lightning', 'frost', 'cleave'], side: ['wind', 'swap'] },
  showStats: false,
  playerName: 'Mago',
  sandboxWorld: 'meadow',
  calibration: null,
  handProfiles: {},
};

export function createSettingsStore(): PersistentStore<Settings> {
  return new PersistentStore<Settings>({
    key: 'manomagia.settings',
    version: 2,
    schema: settingsSchema,
    defaults: defaultSettings,
    migrations: {
      // v1 → v2: arrivano le mani libere (ogni mano lancia e para); chi aveva il vecchio default passa alla nuova modalità
      1: (old) => ({ ...old, offHandMode: old.offHandMode === 'shield' ? 'free' : old.offHandMode === 'spells' ? 'free' : old.offHandMode }),
    },
  });
}

export const QUALITY = {
  // grassShadows: l'erba riceve le ombre del sole (costo per frammento sul prato)
  // low è il default dei telefoni: risoluzione 1.5× (a 1× su uno schermo retina è tutto sfocato) e bloom acceso;
  // se il telefono fatica, la risoluzione dinamica scende da sola fino a 0.7×
  low: { pixelRatio: 1.5, shadows: 1024, grass: 0.5, bloom: true, maxActiveBodies: 250, particles: 1500, grassShadows: false, distortion: false, smaa: false, ao: false },
  medium: { pixelRatio: 1.5, shadows: 2048, grass: 0.8, bloom: true, maxActiveBodies: 450, particles: 3000, grassShadows: true, distortion: true, smaa: true, ao: false },
  high: { pixelRatio: 2, shadows: 4096, grass: 1, bloom: true, maxActiveBodies: 700, particles: 5000, grassShadows: true, distortion: true, smaa: true, ao: true },
} as const;
export type QualityPreset = (typeof QUALITY)[keyof typeof QUALITY];
