// Angoli della testa dai 478 punti del Face Landmarker. Geometria semplice e verificabile nei test:
// la profondità (z) dei punti dice di quanto la faccia è girata, il rapporto x/y quanto è inclinata.
// x e z sono in larghezze d'immagine, y in altezze: `aspect` (larghezza/altezza) li porta alla stessa scala.
import type { HeadPose } from './source';

/** indici del Face Mesh: guance (destra del giocatore = a sinistra nell'immagine), fronte, mento, angoli esterni degli occhi */
export const FACE = {
  rCheek: 234, lCheek: 454, forehead: 10, chin: 152, rEye: 33, lEye: 263,
  /** angoli interni degli occhi, palpebre (su/giù) e centro dell'iride (solo con 478 punti) */
  rEyeIn: 133, lEyeIn: 362, rLidUp: 159, rLidDown: 145, lLidUp: 386, lLidDown: 374, rIris: 468, lIris: 473,
} as const;

/** quanto vale (in radianti) lo spostamento dell'iride di una larghezza d'occhio: stima grezza */
const GAZE_GAIN = 2;

/** Legge un punto (x, y, z) dal buffer piatto dei punti del viso. */
function px(p: ArrayLike<number>, i: number): number {
  return p[i * 3]!;
}
function py(p: ArrayLike<number>, i: number): number {
  return p[i * 3 + 1]!;
}
function pz(p: ArrayLike<number>, i: number): number {
  return p[i * 3 + 2]!;
}

/**
 * Stima yaw, pitch e roll (radianti) da punti del viso in coordinate d'immagine NON specchiata.
 * - yaw: vettore guancia destra → guancia sinistra; girando la testa a sinistra la guancia sinistra si allontana (z cresce).
 * - pitch: vettore fronte → mento; guardando in su il mento viene avanti (z cala).
 * - roll: vettore tra gli angoli degli occhi nel piano dell'immagine.
 */
export function headPoseFromFace(p: ArrayLike<number>, aspect: number, out: HeadPose): HeadPose {
  const cx = (px(p, FACE.lCheek) - px(p, FACE.rCheek)) * aspect;
  const cz = (pz(p, FACE.lCheek) - pz(p, FACE.rCheek)) * aspect;
  out.yaw = Math.atan2(cz, cx);
  const vy = py(p, FACE.chin) - py(p, FACE.forehead);
  const vz = (pz(p, FACE.chin) - pz(p, FACE.forehead)) * aspect;
  out.pitch = Math.atan2(-vz, vy);
  const ex = (px(p, FACE.lEye) - px(p, FACE.rEye)) * aspect;
  const ey = py(p, FACE.lEye) - py(p, FACE.rEye);
  // l'occhio sinistro più in basso (y cresce) = testa inclinata verso la sinistra del giocatore
  out.roll = Math.atan2(ey, ex);
  out.gazeYaw = 0;
  out.gazePitch = 0;
  if (p.length >= 478 * 3) {
    // iride rispetto al centro dell'occhio, in larghezze d'occhio: guardando alla propria sinistra le iridi
    // vanno verso destra nell'immagine (positivo, come yaw); guardando in su salgono (pitch positivo)
    let gx = 0;
    let gy = 0;
    for (const [out_, in_, up, down, iris] of [
      [FACE.rEye, FACE.rEyeIn, FACE.rLidUp, FACE.rLidDown, FACE.rIris],
      [FACE.lEye, FACE.lEyeIn, FACE.lLidUp, FACE.lLidDown, FACE.lIris],
    ] as const) {
      const w = Math.max(1e-4, Math.abs(px(p, out_) - px(p, in_)));
      gx += (px(p, iris) - (px(p, out_) + px(p, in_)) / 2) / w;
      gy += ((py(p, up) + py(p, down)) / 2 - py(p, iris)) / (w / aspect);
    }
    out.gazeYaw = (gx / 2) * GAZE_GAIN;
    out.gazePitch = (gy / 2) * GAZE_GAIN;
  }
  return out;
}
