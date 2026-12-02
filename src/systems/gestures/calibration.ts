// Calibrazione guidata (~15 s): dimensione della mano, scatola di interazione comoda, pizzico personale.
// Indipendente dalla UI: riceve una callback per mostrare istruzioni e avanzamento.
//
// Robusta a sfondi disordinati, mosso e poca luce:
//  · un frame storto o perso NON azzera il passo: l'avanzamento cala piano (HoldMeter) invece di ripartire da 0;
//  · "ferma" si misura con una media mobile del movimento, non frame per frame (il tremolio del tracker non conta);
//  · ogni valore è la MEDIANA dei campioni raccolti, non l'ultimo o il minimo (un frame sbagliato non pesa);
//  · il pizzico misurato viene limitato a valori plausibili (vedi sanitizeCalibration).
import { LM, dist2 } from './landmarks';
import { DEFAULT_CALIBRATION, rawPalm, sanitizeCalibration, type Calibration } from './features';

export { sanitizeCalibration };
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

/** movimento medio del palmo (frazione dell'immagine per frame) sotto cui la mano è "ferma" */
export const STILL_MOTION = 0.018;
/** sotto questo rapporto il pizzico della calibrazione è credibile */
export const CALIB_PINCH_MAX = 0.35;
/** Mediana (copia l'array: chiamata solo a fine passo, non per frame). NaN se vuoto. */
export function median(values: readonly number[]): number {
  if (!values.length) return Number.NaN;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * Avanzamento di un passo "tieni la posa per N ms" tollerante: quando la condizione manca l'avanzamento
 * cala a velocità `decay` (×) invece di azzerarsi, così uno sfarfallio del tracker non fa ricominciare.
 */
export class HoldMeter {
  private heldMs = 0;

  constructor(public needMs: number, public decay = 1.5) {}

  update(ok: boolean, dtMs: number): number {
    const dt = Math.min(100, Math.max(0, dtMs));
    this.heldMs = ok ? this.heldMs + dt : Math.max(0, this.heldMs - dt * this.decay);
    return this.progress;
  }

  get progress(): number {
    return Math.min(1, this.heldMs / this.needMs);
  }

  reset(needMs = this.needMs): void {
    this.needMs = needMs;
    this.heldMs = 0;
  }
}

/** Media mobile del movimento del palmo: "ferma" non dipende da un singolo frame tremolante. */
export class StillDetector {
  private last: { x: number; y: number } | null = null;
  private motion = 1;

  update(p: { x: number; y: number }): boolean {
    const d = this.last ? Math.hypot(p.x - this.last.x, p.y - this.last.y) : 1;
    this.last = this.last ?? { x: 0, y: 0 };
    this.last.x = p.x;
    this.last.y = p.y;
    this.motion += (d - this.motion) * 0.35;
    return this.motion < STILL_MOTION;
  }

  lost(): void {
    this.last = null;
    this.motion = 1;
  }
}

export function runCalibration(hands: HandInput, ui: CalibrationUi, signal: AbortSignal): Promise<Calibration> {
  return new Promise((resolve, reject) => {
    const order: Array<Exclude<CalibrationStep, 'done'>> = ['open-center', 'top-left', 'bottom-right', 'pinch'];
    let idx = 0;
    let lastT = 0;
    const meter = new HoldMeter(STEP_HOLD_MS[order[0]!]);
    const still = new StillDetector();
    const sizes: number[] = [];
    const xs: number[] = [];
    const ys: number[] = [];
    const pinches: number[] = [];
    const result: Calibration = { ...DEFAULT_CALIBRATION, boxMin: [...DEFAULT_CALIBRATION.boxMin], boxMax: [...DEFAULT_CALIBRATION.boxMax] };
    hands.suspended = true;

    const finish = (ok: boolean) => {
      off();
      hands.suspended = false;
      if (!ok) return reject(new DOMException('annullata', 'AbortError'));
      ui.step('done', 1, true);
      resolve(sanitizeCalibration(result));
    };
    signal.addEventListener('abort', () => finish(false), { once: true });

    ui.step(order[0]!, 0, false);
    const off = hands.onFrame((obs, f) => {
      const step = order[idx];
      if (!step) return;
      const now = performance.now();
      const dt = lastT ? now - lastT : 33;
      lastT = now;
      if (!obs || !f) {
        still.lost();
        ui.step(step, meter.update(false, dt), false);
        return;
      }
      const palm = rawPalm(obs.image);
      const isStill = still.update(palm);
      // almeno 3 dita distese: con mosso o poca luce un dito "sparisce" spesso
      const open = f.fingersUp >= 3;
      let ok = false;
      switch (step) {
        case 'open-center':
          ok = open && isStill && Math.abs(palm.x - 0.5) < 0.22 && Math.abs(palm.y - 0.5) < 0.28;
          if (ok) sizes.push(dist2(obs.image, LM.WRIST, LM.MIDDLE_MCP, 4 / 3));
          break;
        case 'top-left':
        case 'bottom-right': {
          const tl = step === 'top-left';
          ok = isStill && (tl ? palm.x < 0.5 && palm.y < 0.5 : palm.x > 0.5 && palm.y > 0.5);
          if (ok) {
            xs.push(palm.x);
            ys.push(palm.y);
          }
          break;
        }
        case 'pinch':
          ok = f.pinchRatio < CALIB_PINCH_MAX;
          if (ok) pinches.push(f.pinchRatio);
          break;
      }
      const progress = meter.update(ok, dt);
      ui.step(step, progress, true);
      if (progress < 1) return;
      switch (step) {
        case 'open-center':
          if (sizes.length) result.handSize = median(sizes);
          break;
        case 'top-left':
          if (xs.length) result.boxMin = [median(xs), median(ys)];
          break;
        case 'bottom-right':
          if (xs.length) result.boxMax = [median(xs), median(ys)];
          break;
        case 'pinch':
          if (pinches.length) result.pinchClose = median(pinches);
          break;
      }
      sizes.length = xs.length = ys.length = pinches.length = 0;
      idx++;
      if (idx >= order.length) return finish(true);
      meter.reset(STEP_HOLD_MS[order[idx]!]);
      ui.step(order[idx]!, 0, true);
    });
  });
}
