// Angoli della testa dai 478 punti del Face Landmarker. Geometria semplice e verificabile nei test:
// la profondità (z) dei punti dice di quanto la faccia è girata, il rapporto x/y quanto è inclinata.
// x e z sono in larghezze d'immagine, y in altezze: `aspect` (larghezza/altezza) li porta alla stessa scala.
import type { HeadPose } from './source';

/** indici del Face Mesh: guance (destra del giocatore = a sinistra nell'immagine), fronte, mento, angoli esterni degli occhi */
export const FACE = { rCheek: 234, lCheek: 454, forehead: 10, chin: 152, rEye: 33, lEye: 263 } as const;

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
  return out;
}
