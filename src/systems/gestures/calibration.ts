// Calibrazione guidata (~15 s): dimensione della mano, scatola di interazione comoda, pizzico personale.
// Indipendente dalla UI: riceve una callback per mostrare istruzioni e avanzamento.
import { LM, dist2 } from './landmarks';
import { DEFAULT_CALIBRATION, rawPalm, type Calibration } from './features';
import type { HandInput } from './handInput';

export type CalibrationStep = 'open-center' | 'top-left' | 'bottom-right' | 'pinch' | 'done';

export interface CalibrationUi {
  step(step: CalibrationStep, progress: number, handVisible: boolean): void;
}

const STEP_HOLD_MS: Record<Exclude<CalibrationStep, 'done'>, number> = {
  'open-center': 1200,
  'top-left': 900,
  'bottom-right': 900,
  pinch: 700,
};

export function runCalibration(hands: HandInput, ui: CalibrationUi, signal: AbortSignal): Promise<Calibration> {
  return new Promise((resolve, reject) => {
    const order: Array<Exclude<CalibrationStep, 'done'>> = ['open-center', 'top-left', 'bottom-right', 'pinch'];
    let idx = 0;
    let holdStart = 0;
    let lastPalm: { x: number; y: number } | null = null;
    const sizes: number[] = [];
    const pinches: number[] = [];
    const result: Calibration = { ...DEFAULT_CALIBRATION, boxMin: [...DEFAULT_CALIBRATION.boxMin], boxMax: [...DEFAULT_CALIBRATION.boxMax] };
    hands.suspended = true;

    const finish = (ok: boolean) => {
      off();
      hands.suspended = false;
      if (!ok) return reject(new DOMException('annullata', 'AbortError'));
      // la scatola deve avere una dimensione sensata
      for (const a of [0, 1] as const) {
        if (result.boxMax[a] - result.boxMin[a] < 0.2) {
          const c = (result.boxMax[a] + result.boxMin[a]) / 2;
          result.boxMin[a] = c - 0.15;
          result.boxMax[a] = c + 0.15;
        }
      }
      ui.step('done', 1, true);
      resolve(result);
    };
    signal.addEventListener('abort', () => finish(false), { once: true });

    ui.step(order[0]!, 0, false);
    const off = hands.onFrame((obs, f) => {
      const step = order[idx];
      if (!step) return;
      const now = performance.now();
      if (!obs || !f) {
        holdStart = 0;
        ui.step(step, 0, false);
        return;
      }
      const palm = rawPalm(obs.image);
      const still = lastPalm ? Math.hypot(palm.x - lastPalm.x, palm.y - lastPalm.y) < 0.012 : false;
      lastPalm = palm;
      const open = f.fingersUp >= 4;
      let ok = false;
      switch (step) {
        case 'open-center':
          ok = open && still && Math.abs(palm.x - 0.5) < 0.2 && Math.abs(palm.y - 0.5) < 0.25;
          if (ok) sizes.push(dist2(obs.image, LM.WRIST, LM.MIDDLE_MCP, 4 / 3));
          break;
        case 'top-left':
          ok = still && palm.x < 0.5 && palm.y < 0.5;
          if (ok) result.boxMin = [palm.x, palm.y];
          break;
        case 'bottom-right':
          ok = still && palm.x > 0.5 && palm.y > 0.5;
          if (ok) result.boxMax = [palm.x, palm.y];
          break;
        case 'pinch':
          ok = f.pinchRatio < 0.4;
          if (ok) pinches.push(f.pinchRatio);
          break;
      }
      if (!ok) {
        holdStart = 0;
        ui.step(step, 0, true);
        return;
      }
      holdStart ||= now;
      const progress = Math.min(1, (now - holdStart) / STEP_HOLD_MS[step]);
      ui.step(step, progress, true);
      if (progress >= 1) {
        if (step === 'open-center' && sizes.length) {
          sizes.sort((a, b) => a - b);
          result.handSize = sizes[Math.floor(sizes.length / 2)]!;
        }
        if (step === 'pinch' && pinches.length) result.pinchClose = Math.min(...pinches);
        idx++;
        holdStart = 0;
        if (idx >= order.length) finish(true);
        else ui.step(order[idx]!, 0, true);
      }
    });
  });
}
