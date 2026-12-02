// Filtro One Euro (Casiez et al. 2012): poco tremolio da fermi, poco ritardo in movimento.
export interface OneEuroParams {
  minCutoff: number;
  beta: number;
  dCutoff: number;
}

function alpha(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  private x: number | null = null;
  private dx = 0;

  constructor(public params: OneEuroParams) {}

  filter(value: number, dt: number): number {
    if (this.x === null || dt <= 0) {
      this.x = value;
      this.dx = 0;
      return value;
    }
    const a_d = alpha(this.params.dCutoff, dt);
    const rawDx = (value - this.x) / dt;
    this.dx = this.dx + a_d * (rawDx - this.dx);
    const cutoff = this.params.minCutoff + this.params.beta * Math.abs(this.dx);
    const a = alpha(cutoff, dt);
    this.x = this.x + a * (value - this.x);
    return this.x;
  }

  reset(): void {
    this.x = null;
    this.dx = 0;
  }
}

/** Filtra in blocco un array di valori (es. 21 punti × 3). */
export class ArrayFilter {
  private filters: OneEuroFilter[];
  readonly out: Float32Array;

  constructor(size: number, params: OneEuroParams) {
    this.filters = Array.from({ length: size }, () => new OneEuroFilter(params));
    this.out = new Float32Array(size);
  }

  setParams(p: OneEuroParams): void {
    for (const f of this.filters) f.params = p;
  }

  apply(input: Float32Array, dt: number): Float32Array {
    for (let i = 0; i < this.filters.length; i++) this.out[i] = this.filters[i]!.filter(input[i]!, dt);
    return this.out;
  }

  reset(): void {
    for (const f of this.filters) f.reset();
  }
}
