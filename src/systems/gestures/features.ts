// Estrazione di feature da 21 landmark. Funzioni pure: facili da testare con mani sintetiche o registrate.
import { FINGERS, LM, dist2, dist3 } from './landmarks';

export interface Calibration {
  /** dimensione di riferimento della mano nell'immagine (polso → MCP medio) */
  handSize: number;
  /** scatola di interazione comoda, coordinate immagine già specchiate [0..1] */
  boxMin: [number, number];
  boxMax: [number, number];
  /** rapporto di pizzico misurato chiudendo pollice e indice */
  pinchClose: number;
}

export const DEFAULT_CALIBRATION: Calibration = {
  handSize: 0.16,
  boxMin: [0.22, 0.18],
  boxMax: [0.78, 0.72],
  pinchClose: 0.12,
};

/** pizzico misurato plausibile: fuori da qui la misura si riporta al limite più vicino */
const PINCH_PLAUSIBLE: readonly [number, number] = [0.02, 0.3];
/** dimensione della mano plausibile (frazione dell'immagine) */
const HAND_SIZE_PLAUSIBLE: readonly [number, number] = [0.05, 0.4];

/**
 * Riporta una calibrazione a valori sensati: scatola abbastanza grande, dimensione della mano e pizzico
 * plausibili. Serve anche per i profili salvati prima di queste regole (calibrazioni storte già in memoria).
 */
export function sanitizeCalibration(c: Calibration): Calibration {
  const out: Calibration = { ...c, boxMin: [c.boxMin[0], c.boxMin[1]], boxMax: [c.boxMax[0], c.boxMax[1]] };
  for (const a of [0, 1] as const) {
    let lo = Math.max(0, Math.min(out.boxMin[a], out.boxMax[a]));
    let hi = Math.min(1, Math.max(out.boxMin[a], out.boxMax[a]));
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      lo = DEFAULT_CALIBRATION.boxMin[a];
      hi = DEFAULT_CALIBRATION.boxMax[a];
    }
    if (hi - lo < 0.2) {
      const mid = (hi + lo) / 2;
      lo = mid - 0.15;
      hi = mid + 0.15;
    }
    out.boxMin[a] = lo;
    out.boxMax[a] = hi;
  }
  const hs = out.handSize;
  if (!(hs >= HAND_SIZE_PLAUSIBLE[0] && hs <= HAND_SIZE_PLAUSIBLE[1])) out.handSize = DEFAULT_CALIBRATION.handSize;
  const pc = out.pinchClose;
  out.pinchClose = Number.isFinite(pc) ? Math.min(PINCH_PLAUSIBLE[1], Math.max(PINCH_PLAUSIBLE[0], pc)) : DEFAULT_CALIBRATION.pinchClose;
  return out;
}

/** margine minimo (frazione dell'immagine) tra la mano e il bordo dell'inquadratura */
const EDGE_MARGIN = 0.06;
/** di quanto (frazione della larghezza/altezza) si restringe la scatola per lato */
const BOX_SHRINK = 0.08;

/**
 * Scatola "sicura" da una calibrazione. Vicino ai bordi dell'inquadratura il tracker perde la mano (le dita
 * escono dall'immagine), quindi gli angoli della scatola devono lasciare tutta la mano dentro: in alto serve
 * spazio per le dita (~1,6 volte la dimensione polso→nocche), ai lati e in basso meno. La scatola è anche un
 * po' più piccola di quella calibrata: i bordi dello schermo, dove la visuale ruota, si raggiungono senza
 * allungare il braccio fino al limite.
 */
export function safeBox(c: Calibration): Calibration {
  const h = Math.min(0.25, Math.max(0.05, c.handSize));
  const lim = [
    [EDGE_MARGIN + 0.75 * h, 1 - EDGE_MARGIN - 0.75 * h],
    [EDGE_MARGIN + 1.6 * h, 1 - EDGE_MARGIN - 0.5 * h],
  ] as const;
  const boxMin: [number, number] = [0, 0];
  const boxMax: [number, number] = [0, 0];
  for (const a of [0, 1] as const) {
    let lo = Math.max(c.boxMin[a], lim[a][0]);
    let hi = Math.min(c.boxMax[a], lim[a][1]);
    const shrink = (hi - lo) * BOX_SHRINK;
    lo += shrink;
    hi -= shrink;
    // mai più piccola di 0,2: con troppo guadagno il cursore trema
    if (hi - lo < 0.2) {
      const mid = Math.min(lim[a][1] - 0.1, Math.max(lim[a][0] + 0.1, (lo + hi) / 2));
      lo = mid - 0.1;
      hi = mid + 0.1;
    }
    boxMin[a] = lo;
    boxMax[a] = hi;
  }
  return { ...c, boxMin, boxMax };
}

export interface HandFeatures {
  handedness: 'Left' | 'Right';
  score: number;
  /** distanza punta pollice–punta indice / dimensione mano (mondo). Piccolo = pizzico */
  pinchRatio: number;
  /** per pollice, indice, medio, anulare, mignolo: >1 disteso, <1 piegato */
  extension: [number, number, number, number, number];
  /** dita (escluso pollice) considerate distese con la soglia di default */
  fingersUp: number;
  /** centro del palmo nell'immagine specchiata (come uno specchio: destra = destra) */
  palm: { x: number; y: number };
  indexTip: { x: number; y: number };
  /** cursore normalizzato nella scatola calibrata (può uscire da [0,1]) */
  cursor: { x: number; y: number };
  /** dimensione apparente / dimensione calibrata: >1 mano più vicina alla camera */
  depth: number;
  /** componente z della normale del palmo nel mondo: segno = palmo verso camera o no */
  palmFacing: number;
  /**
   * profondità rispetto alla posizione "di riposo" recente della mano (1 = dove sta di solito,
   * 1,2 = spinta del 20% verso la camera). La calcola HandChannel; computeFeatures mette 1.
   */
  depthRel: number;
  /** velocità di avvicinamento alla camera (ln profondità al secondo, >0 = verso la camera). La calcola HandChannel. */
  depthRate: number;
  /** quanto il palmo guarda in alto (1 = palmo in su, −1 = in giù, 0 = di lato o verso la camera) */
  palmUp: number;
  /**
   * velocità del palmo nell'immagine specchiata, in "mani al secondo" (x destra, y SU), smussata.
   * La calcola HandChannel; computeFeatures mette 0.
   */
  vel: { x: number; y: number };
  /**
   * di quanto la distanza pollice–indice è risalita sopra il minimo recente (stessa unità di pinchRatio).
   * La calcola HandChannel (vedi gripMemory.ts); computeFeatures mette 0.
   */
  pinchRise: number;
  /** di quanto l'apertura media delle dita lunghe è risalita sopra il minimo recente. La calcola HandChannel. */
  openRise: number;
}

export interface FeatureOptions {
  aspect: number;
  calibration: Calibration;
  cursorPoint: 'palm' | 'index-tip';
  extendedThreshold: number;
}

const PALM_POINTS = [LM.WRIST, LM.INDEX_MCP, LM.MIDDLE_MCP, LM.RING_MCP, LM.PINKY_MCP];

export function computeFeatures(
  image: Float32Array,
  world: Float32Array,
  handedness: 'Left' | 'Right',
  score: number,
  opts: FeatureOptions,
): HandFeatures {
  const handWorld = Math.max(1e-4, dist3(world, LM.WRIST, LM.MIDDLE_MCP));
  const pinchRatio = dist3(world, LM.THUMB_TIP, LM.INDEX_TIP) / handWorld;

  // Estensione delle dita: |polso→punta| / |polso→PIP|. Invariante a scala e rotazione.
  const ext: number[] = [];
  const thumbBase = Math.max(1e-4, dist3(world, LM.THUMB_MCP, LM.INDEX_MCP));
  ext.push(dist3(world, LM.THUMB_TIP, LM.INDEX_MCP) / thumbBase);
  for (const f of FINGERS) {
    const pip = Math.max(1e-4, dist3(world, LM.WRIST, f[1]));
    ext.push(dist3(world, LM.WRIST, f[3]) / pip);
  }
  let fingersUp = 0;
  for (let i = 1; i < 5; i++) if (ext[i]! > opts.extendedThreshold) fingersUp++;

  let px = 0;
  let py = 0;
  for (const i of PALM_POINTS) {
    px += image[i * 3]!;
    py += image[i * 3 + 1]!;
  }
  px /= PALM_POINTS.length;
  py /= PALM_POINTS.length;
  // Specchiamo x: il giocatore vede la propria mano come in uno specchio.
  const palm = { x: 1 - px, y: py };
  const indexTip = { x: 1 - image[LM.INDEX_TIP * 3]!, y: image[LM.INDEX_TIP * 3 + 1]! };

  const src = opts.cursorPoint === 'palm' ? palm : indexTip;
  const c = opts.calibration;
  const cursor = {
    x: (src.x - c.boxMin[0]) / Math.max(0.05, c.boxMax[0] - c.boxMin[0]),
    y: (src.y - c.boxMin[1]) / Math.max(0.05, c.boxMax[1] - c.boxMin[1]),
  };

  const sizeImg = dist2(image, LM.WRIST, LM.MIDDLE_MCP, opts.aspect);
  const depth = sizeImg / Math.max(1e-4, c.handSize);

  // Normale del palmo dal triangolo polso / MCP indice / MCP mignolo.
  const ax = world[LM.INDEX_MCP * 3]! - world[0]!;
  const ay = world[LM.INDEX_MCP * 3 + 1]! - world[1]!;
  const bx = world[LM.PINKY_MCP * 3]! - world[0]!;
  const by = world[LM.PINKY_MCP * 3 + 1]! - world[1]!;
  let nz = ax * by - ay * bx;
  const az = world[LM.INDEX_MCP * 3 + 2]! - world[2]!;
  const bz = world[LM.PINKY_MCP * 3 + 2]! - world[2]!;
  const nx = ay * bz - az * by;
  const ny = az * bx - ax * bz;
  const len = Math.hypot(nx, ny, nz) || 1;
  nz /= len;
  const palmFacing = handedness === 'Right' ? nz : -nz;
  // la normale (per la destra) esce dal palmo; nel mondo di MediaPipe y punta in basso
  const palmUp = -(handedness === 'Right' ? ny : -ny) / len;

  return {
    handedness,
    score,
    pinchRatio,
    extension: ext as HandFeatures['extension'],
    fingersUp,
    palm,
    indexTip,
    cursor,
    depth,
    palmFacing,
    depthRel: 1,
    depthRate: 0,
    palmUp,
    vel: { x: 0, y: 0 },
    pinchRise: 0,
    openRise: 0,
  };
}

/** Palmo grezzo specchiato (per la calibrazione). */
export function rawPalm(image: Float32Array): { x: number; y: number } {
  let px = 0;
  let py = 0;
  for (const i of PALM_POINTS) {
    px += image[i * 3]!;
    py += image[i * 3 + 1]!;
  }
  return { x: 1 - px / PALM_POINTS.length, y: py / PALM_POINTS.length };
}
