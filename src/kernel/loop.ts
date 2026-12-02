// Game loop a passo fisso con interpolazione. Separare simulazione e presentazione è il prerequisito
// per riavvolgimento del tempo, replay e multiplayer.
import { log } from './log';

export type Phase = 'input' | 'gameplay' | 'physics' | 'post-physics' | 'presentation';
const PHASE_ORDER: Phase[] = ['input', 'gameplay', 'physics', 'post-physics', 'presentation'];

export interface FixedContext {
  dt: number;
  tick: number;
  time: number;
}

export interface FrameContext {
  /** delta reale in secondi (già moltiplicato per timeScale) */
  dt: number;
  /** delta reale non scalato (UI, input) */
  realDt: number;
  time: number;
  /** 0..1 posizione tra due passi fissi, per interpolare */
  alpha: number;
  frame: number;
}

export interface System {
  id: string;
  phase: Phase;
  order?: number;
  enabled?: boolean;
  fixedUpdate?(ctx: FixedContext): void;
  update?(ctx: FrameContext): void;
}

export interface LoopOptions {
  fixedDt?: number;
  maxSubSteps?: number;
}

export class GameLoop {
  readonly fixedDt: number;
  readonly maxSubSteps: number;
  timeScale = 1;
  paused = false;

  private systems: System[] = [];
  private accumulator = 0;
  private tick = 0;
  private simTime = 0;
  private frame = 0;
  private rafId = 0;
  private last = 0;
  private running = false;
  /** quante volte di fila abbiamo raggiunto maxSubSteps (spirale della morte) */
  overloadedFrames = 0;

  constructor(opts: LoopOptions = {}) {
    this.fixedDt = opts.fixedDt ?? 1 / 60;
    this.maxSubSteps = opts.maxSubSteps ?? 3;
  }

  add(system: System): () => void {
    this.systems.push(system);
    this.sort();
    return () => this.remove(system.id);
  }

  remove(id: string): void {
    this.systems = this.systems.filter((s) => s.id !== id);
  }

  has(id: string): boolean {
    return this.systems.some((s) => s.id === id);
  }

  private sort(): void {
    this.systems.sort((a, b) => {
      const p = PHASE_ORDER.indexOf(a.phase) - PHASE_ORDER.indexOf(b.phase);
      return p !== 0 ? p : (a.order ?? 0) - (b.order ?? 0);
    });
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const step = (now: number) => {
      if (!this.running) return;
      const realDt = Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      this.advance(realDt);
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  /** Avanza il gioco di `realDt` secondi. Separato da RAF per poterlo testare. */
  advance(realDt: number): void {
    this.frame++;
    const scaled = this.paused ? 0 : realDt * this.timeScale;

    this.runInput();

    this.accumulator += scaled;
    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxSubSteps) {
      const fctx: FixedContext = { dt: this.fixedDt, tick: this.tick++, time: this.simTime };
      for (const s of this.systems) {
        if (s.enabled === false || !s.fixedUpdate || s.phase === 'input' || s.phase === 'presentation') continue;
        this.safe(s, () => s.fixedUpdate!(fctx));
      }
      this.simTime += this.fixedDt;
      this.accumulator -= this.fixedDt;
      steps++;
    }
    if (steps === this.maxSubSteps && this.accumulator >= this.fixedDt) {
      // Troppo lavoro: scartiamo il tempo in eccesso invece di accumulare ritardo.
      this.accumulator = 0;
      this.overloadedFrames++;
    } else {
      this.overloadedFrames = 0;
    }

    const ctx: FrameContext = {
      dt: scaled,
      realDt,
      time: this.simTime,
      alpha: this.accumulator / this.fixedDt,
      frame: this.frame,
    };
    for (const s of this.systems) {
      if (s.enabled === false || !s.update || s.phase === 'input') continue;
      this.safe(s, () => s.update!(ctx));
    }
  }

  private runInput(): void {
    const ctx: FrameContext = { dt: 0, realDt: 0, time: this.simTime, alpha: 0, frame: this.frame };
    for (const s of this.systems) {
      if (s.phase !== 'input' || s.enabled === false || !s.update) continue;
      this.safe(s, () => s.update!(ctx));
    }
  }

  private errorCounts = new Map<string, number>();
  private safe(s: System, fn: () => void): void {
    try {
      fn();
    } catch (err) {
      const n = (this.errorCounts.get(s.id) ?? 0) + 1;
      this.errorCounts.set(s.id, n);
      if (n <= 3) log.error('loop', `sistema "${s.id}" ha lanciato`, err);
      if (n === 50) {
        // Un sistema che fallisce sempre viene disattivato per non bloccare il gioco.
        s.enabled = false;
        log.error('loop', `sistema "${s.id}" disattivato dopo errori ripetuti`);
      }
    }
  }

  get stats(): { tick: number; frame: number; simTime: number } {
    return { tick: this.tick, frame: this.frame, simTime: this.simTime };
  }
}
