// Indicatore del nemico: sopra la sua testa quando è inquadrato, altrimenti una freccia sul bordo
// dello schermo che punta verso di lui. Matematica pura, niente DOM: si testa da sola.

export interface MarkerPlace {
  /** posizione in pixel (origine in alto a sinistra) */
  x: number;
  y: number;
  /** true = è inquadrato (segno sopra la testa); false = freccia sul bordo */
  onScreen: boolean;
  /** direzione della freccia in radianti (0 = verso destra, cresce in senso orario sullo schermo) */
  angle: number;
}

/**
 * ndcX/ndcY: posizione proiettata (-1..1); camX/camY: posizione nello spazio della camera
 * (x a destra, y in alto); behind: il punto è dietro la camera. margin: distanza dal bordo in pixel.
 * Scrive in out (niente allocazioni per frame) e lo restituisce.
 */
export function placeMarker(
  ndcX: number,
  ndcY: number,
  camX: number,
  camY: number,
  behind: boolean,
  width: number,
  height: number,
  margin: number,
  out: MarkerPlace,
): MarkerPlace {
  const cx = width / 2;
  const cy = height / 2;
  if (!behind && Math.abs(ndcX) <= 1 && Math.abs(ndcY) <= 1) {
    out.onScreen = true;
    out.x = Math.min(width - margin, Math.max(margin, (ndcX + 1) * cx));
    out.y = Math.min(height - margin, Math.max(margin, (1 - ndcY) * cy));
    out.angle = Math.PI / 2;
    return out;
  }
  // fuori schermo: la direzione nello spazio della camera vale anche quando è alle spalle
  let dx = camX;
  let dy = -camY;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) dy = 1; // proprio dietro: freccia in basso
  const sx = Math.abs(dx) > 1e-6 ? (cx - margin) / Math.abs(dx) : Infinity;
  const sy = Math.abs(dy) > 1e-6 ? (cy - margin) / Math.abs(dy) : Infinity;
  const s = Math.min(sx, sy);
  out.onScreen = false;
  out.x = cx + dx * s;
  out.y = cy + dy * s;
  out.angle = Math.atan2(dy, dx);
  return out;
}
