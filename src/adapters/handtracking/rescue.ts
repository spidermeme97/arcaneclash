// Recupero delle mani perse con l'aiuto del corpo. Il riconoscimento delle mani cerca il palmo
// nell'immagine intera rimpicciolita: una mano piccola (lontana) o mossa sparisce. Il Pose Landmarker invece
// vede ancora il polso. Allora si ritaglia un quadrato attorno alla mano (dal gomito oltre il polso),
// lo si ingrandisce e si cerca la mano lì dentro. Dalle registrazioni: ~30% dei frame con il polso
// visibile non aveva nessuna mano riconosciuta.
import { ARM } from '../bodytracking/source';

export interface RescueCrop {
  /** quadrato nell'immagine, in pixel */
  x: number;
  y: number;
  side: number;
}

/** visibilità minima del polso per tentare */
export const RESCUE_MIN_VIS = 0.5;
/** distanza (in altezze d'immagine) entro cui una mano già riconosciuta "copre" un polso */
const COVERED = 0.12;

/**
 * Polsi da recuperare: visibili, dentro l'immagine e senza una mano riconosciuta vicina.
 * `hands` = polsi delle mani riconosciute (x, y immagine 0..1). Ritorna gli indici ARM dei polsi (al più 2) in `out`.
 */
export function wristsToRescue(arms: ArrayLike<number>, hands: ArrayLike<number>, nHands: number, aspect: number, out: number[]): number[] {
  out.length = 0;
  for (const wr of [ARM.lWrist, ARM.rWrist]) {
    const x = arms[wr * 3]!;
    const y = arms[wr * 3 + 1]!;
    if (arms[wr * 3 + 2]! < RESCUE_MIN_VIS || x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98) continue;
    let covered = false;
    for (let i = 0; i < nHands; i++) {
      const dx = (hands[i * 2]! - x) * aspect;
      const dy = hands[i * 2 + 1]! - y;
      if (dx * dx + dy * dy < COVERED * COVERED) covered = true;
    }
    if (!covered) out.push(wr);
  }
  return out;
}

/** Quadrato attorno alla mano del polso `wr` (indice ARM), in pixel, dentro l'immagine vw×vh. */
export function rescueCrop(arms: ArrayLike<number>, wr: number, vw: number, vh: number, out: RescueCrop): RescueCrop {
  const el = wr === ARM.lWrist ? ARM.lElbow : ARM.rElbow;
  const wx = arms[wr * 3]! * vw;
  const wy = arms[wr * 3 + 1]! * vh;
  let cx = wx;
  let cy = wy;
  let side = 0.3 * vh;
  if (arms[el * 3 + 2]! >= 0.3) {
    // la mano continua l'avambraccio: centro un po' oltre il polso, lato ~1,5 avambracci
    const fx = wx - arms[el * 3]! * vw;
    const fy = wy - arms[el * 3 + 1]! * vh;
    const len = Math.hypot(fx, fy);
    cx = wx + fx * 0.45;
    cy = wy + fy * 0.45;
    side = Math.min(0.6 * vh, Math.max(0.2 * vh, len * 1.5));
  }
  side = Math.min(side, vw, vh);
  out.side = side;
  out.x = Math.min(vw - side, Math.max(0, cx - side / 2));
  out.y = Math.min(vh - side, Math.max(0, cy - side / 2));
  return out;
}
