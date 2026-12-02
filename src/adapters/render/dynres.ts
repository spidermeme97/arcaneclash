// Risoluzione dinamica con isteresi: scende se il frame medio supera 20 ms (sotto 50 fps) per 1 s,
// risale se resta sotto 17.5 ms per 4 s (raggiungibile anche con vsync a 60 Hz). Livelli discreti e
// un intervallo minimo tra due cambi: ogni cambio rialloca i target del composer, quindi va fatto di rado.

export const DYNRES_LEVELS = [1, 0.85, 0.7] as const;

export interface DynResOptions {
  downAbove?: number;
  upBelow?: number;
  downAfter?: number;
  upAfter?: number;
  cooldown?: number;
}

export class DynamicResolution {
  private level = 0;
  private ema = 1 / 60;
  private slow = 0;
  private fast = 0;
  private sinceChange = 0;
  private readonly downAbove: number;
  private readonly upBelow: number;
  private readonly downAfter: number;
  private readonly upAfter: number;
  private readonly cooldown: number;

  constructor(o: DynResOptions = {}) {
    this.downAbove = o.downAbove ?? 1 / 50;
    this.upBelow = o.upBelow ?? 1 / 57;
    this.downAfter = o.downAfter ?? 1;
    this.upAfter = o.upAfter ?? 4;
    this.cooldown = o.cooldown ?? 2.5;
  }

  get scale(): number {
    return DYNRES_LEVELS[this.level]!;
  }

  get frameMs(): number {
    return this.ema * 1000;
  }

  reset(): void {
    this.level = 0;
    this.slow = this.fast = 0;
    this.sinceChange = 0;
    this.ema = 1 / 60;
  }

  /** Ritorna true se la scala è cambiata (il chiamante deve ridimensionare i target). */
  update(dt: number): boolean {
    if (dt <= 0) return false;
    // scatti isolati (cambio scheda, compilazione) non devono pesare
    const d = Math.min(dt, 0.1);
    this.ema = this.ema * 0.95 + d * 0.05;
    this.sinceChange += d;
    if (this.ema > this.downAbove) {
      this.slow += d;
      this.fast = 0;
    } else if (this.ema < this.upBelow) {
      this.fast += d;
      this.slow = 0;
    } else {
      this.slow = Math.max(0, this.slow - d);
      this.fast = Math.max(0, this.fast - d);
    }
    if (this.sinceChange < this.cooldown) return false;
    if (this.slow > this.downAfter && this.level < DYNRES_LEVELS.length - 1) {
      this.level++;
      this.slow = this.fast = this.sinceChange = 0;
      return true;
    }
    if (this.fast > this.upAfter && this.level > 0) {
      this.level--;
      this.slow = this.fast = this.sinceChange = 0;
      return true;
    }
    return false;
  }
}
