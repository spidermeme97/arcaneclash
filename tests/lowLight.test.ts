import { describe, expect, it } from 'vitest';
import { HAND_TARGET, LIGHT_TARGET, MAX_GAIN, MIN_HAND_GAIN, autoGain, handRoi } from '../src/adapters/handtracking/lowLight';
import { POSES, synthHand } from './helpers/synthHand';

describe('guadagno per la poca luce', () => {
  it('stanza luminosa: nessun guadagno', () => {
    expect(autoGain(0.5, 1)).toBe(1);
    expect(autoGain(LIGHT_TARGET, 1)).toBe(1);
  });

  it('stanza buia: schiarisce, senza superare il massimo', () => {
    expect(autoGain(0.21, 1)).toBe(2);
    expect(autoGain(0.05, 1)).toBe(MAX_GAIN);
    expect(autoGain(0, 1)).toBe(MAX_GAIN);
  });

  it('isteresi: piccole variazioni di luce non cambiano il guadagno', () => {
    const g = autoGain(0.2, 1);
    expect(autoGain(0.195, g)).toBe(g);
    expect(autoGain(0.205, g)).toBe(g);
  });
});

describe('esposizione sulla mano', () => {
  it('mano scura davanti a uno sfondo chiaro: si schiarisce', () => {
    // la mano in controluce misura 0,15 anche se la stanza è luminosa
    expect(autoGain(0.15, 1, MIN_HAND_GAIN, HAND_TARGET)).toBe(3);
    expect(autoGain(0.04, 1, MIN_HAND_GAIN, HAND_TARGET)).toBe(MAX_GAIN);
  });

  it('mano molto illuminata: si può anche scurire, ma non troppo', () => {
    expect(autoGain(0.9, 1, MIN_HAND_GAIN, HAND_TARGET)).toBe(0.75);
    expect(autoGain(1, 1, MIN_HAND_GAIN, HAND_TARGET)).toBeGreaterThanOrEqual(MIN_HAND_GAIN);
  });

  it('il riquadro segue la mano più grande, con margine, dentro l\'immagine', () => {
    const big = synthHand(POSES.open!, { cx: 0.7, cy: 0.5 }).image;
    const small = synthHand(POSES.fist!, { cx: 0.2, cy: 0.5, scale: 0.8 }).image;
    const roi = { x0: 0, y0: 0, x1: 0, y1: 0 };
    expect(handRoi([small, big], roi)).toBe(true);
    let minX = 1;
    let maxX = 0;
    for (let i = 0; i < 21; i++) {
      minX = Math.min(minX, big[i * 3]!);
      maxX = Math.max(maxX, big[i * 3]!);
    }
    expect(roi.x0).toBeLessThan(minX);
    expect(roi.x1).toBeGreaterThan(maxX);
    expect(roi.x0).toBeGreaterThan(0.3); // non include la mano piccola a sinistra
    expect(roi.x1).toBeLessThanOrEqual(1);
    expect(handRoi([], roi)).toBe(false);
  });
});
