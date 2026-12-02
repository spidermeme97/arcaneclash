// Esposizione automatica "sulla mano": funzioni pure, testate in tests/lowLight.test.ts.
//
// La luminosità si misura nel riquadro attorno alla mano (quando si sa dov'è), non sull'immagine intera:
// una mano davanti a uno sfondo chiaro diventa una sagoma scura e va schiarita; davanti al corpo scuro no.
// Lo sfondo può bruciarsi di bianco: al riconoscimento serve vedere la mano, non la stanza.

/** luminosità media a cui portare l'immagine intera (0..1) */
export const LIGHT_TARGET = 0.42;
/** luminosità a cui portare la zona della mano */
export const HAND_TARGET = 0.45;
/** guadagno massimo: oltre, il rumore della webcam conta più della mano */
export const MAX_GAIN = 4;
/** sulla mano si può anche scurire (mano illuminata da una lampada vicina) */
export const MIN_HAND_GAIN = 0.7;
/** passo del guadagno: cambia a scatti, così il riconoscimento non vede un'immagine che "respira" */
const STEP = 0.25;

/** Sotto questa luminosità media la stanza è troppo buia anche col guadagno (avviso al giocatore). */
export const LOW_LIGHT = 0.18;

/**
 * Guadagno da applicare data la luminosità media misurata (prima della correzione).
 * Quantizzato a 0,25 e con isteresi: cambia solo se il valore ideale si allontana di ~un passo da quello attuale.
 */
export function autoGain(light: number, current: number, minGain = 1, target = LIGHT_TARGET): number {
  const wanted = light <= 0 ? MAX_GAIN : Math.min(MAX_GAIN, Math.max(minGain, target / light));
  if (Math.abs(wanted - current) < STEP * 0.75) return current;
  return Math.max(minGain, Math.round(wanted / STEP) * STEP);
}

export interface Roi {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** margine attorno alla mano (frazione della sua dimensione): la mano si muove tra un frame e l'altro */
const ROI_MARGIN = 0.35;
/** riquadro minimo (frazione dell'immagine) */
const ROI_MIN = 0.12;

/**
 * Riquadro (coordinate immagine 0..1) attorno ai 21 punti della mano più grande, con margine.
 * Ritorna false se non ci sono mani. Scrive in `out` (niente allocazioni).
 */
export function handRoi(images: readonly Float32Array[], out: Roi): boolean {
  let best = -1;
  for (const img of images) {
    let x0 = 1;
    let y0 = 1;
    let x1 = 0;
    let y1 = 0;
    for (let i = 0; i < 21; i++) {
      const x = img[i * 3]!;
      const y = img[i * 3 + 1]!;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const area = (x1 - x0) * (y1 - y0);
    if (area <= best) continue;
    best = area;
    const mx = Math.max(ROI_MIN, x1 - x0) * ROI_MARGIN + Math.max(0, ROI_MIN - (x1 - x0)) / 2;
    const my = Math.max(ROI_MIN, y1 - y0) * ROI_MARGIN + Math.max(0, ROI_MIN - (y1 - y0)) / 2;
    out.x0 = Math.max(0, x0 - mx);
    out.y0 = Math.max(0, y0 - my);
    out.x1 = Math.min(1, x1 + mx);
    out.y1 = Math.min(1, y1 + my);
  }
  return best >= 0;
}
