// Scatola di mira "sicura": agli angoli la mano resta tutta nell'inquadratura della webcam.
import { describe, expect, it } from 'vitest';
import { DEFAULT_CALIBRATION, safeBox, type Calibration } from '../src/systems/gestures/features';

/** calibrazione reale di un giocatore (webcam Logitech, registrazione del 01/12/2026) */
const REAL: Calibration = { handSize: 0.1507, boxMin: [0.358, 0.2715], boxMax: [0.7713, 0.8069], pinchClose: 0.2585 };

describe('scatola sicura', () => {
  it('in alto lascia spazio alle dita, ai lati e in basso al palmo', () => {
    const s = safeBox(REAL);
    const h = REAL.handSize;
    expect(s.boxMin[1]).toBeGreaterThanOrEqual(0.06 + 1.6 * h); // punte delle dita dentro l'immagine
    expect(s.boxMax[1]).toBeLessThanOrEqual(1 - 0.06 - 0.5 * h);
    expect(s.boxMin[0]).toBeGreaterThanOrEqual(0.06 + 0.75 * h);
    expect(s.boxMax[0]).toBeLessThanOrEqual(1 - 0.06 - 0.75 * h);
  });

  it('è più piccola della calibrata: i bordi dello schermo si raggiungono prima', () => {
    const s = safeBox(REAL);
    expect(s.boxMax[0]).toBeLessThan(REAL.boxMax[0]);
    expect(s.boxMin[0]).toBeGreaterThan(REAL.boxMin[0]);
    // il palmo dove il tracker perdeva la mano (in alto a destra) è già oltre il bordo dello schermo
    const cx = (0.82 - s.boxMin[0]) / (s.boxMax[0] - s.boxMin[0]);
    expect(cx).toBeGreaterThan(1.1);
  });

  it('non diventa mai troppo piccola, e non tocca le altre misure', () => {
    const tiny: Calibration = { ...DEFAULT_CALIBRATION, boxMin: [0.48, 0.48], boxMax: [0.52, 0.52] };
    const s = safeBox(tiny);
    expect(s.boxMax[0] - s.boxMin[0]).toBeCloseTo(0.2);
    expect(s.boxMax[1] - s.boxMin[1]).toBeCloseTo(0.2);
    expect(s.handSize).toBe(tiny.handSize);
    expect(s.pinchClose).toBe(tiny.pinchClose);
  });
});
