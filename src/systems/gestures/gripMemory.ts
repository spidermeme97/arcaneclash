// Memoria della presa: quanto la mano si è riaperta rispetto a come era chiusa poco fa.
//
// Perché: le soglie assolute (pizzico < 0,32, dito piegato < 1,05...) dipendono dalla mano, dalla webcam,
// dalla luce e dalla calibrazione. Con uno sfondo disordinato o una calibrazione storta una mano che si
// riapre può restare "a metà" sotto la soglia di uscita e il lancio non parte. La risalita RELATIVA,
// invece, è uguale per tutti: chi apre la mano fa salire di molto apertura e distanza pollice–indice
// rispetto al minimo di un attimo prima. Le pose usano questa risalita come seconda via d'uscita.
//
// Funzioni pure e classi senza allocazioni per frame: testate in tests/gripMemory.test.ts.
import type { HandFeatures } from './features';

/** costante di tempo (s) con cui il minimo "dimentica" e risale verso il valore corrente */
export const GRIP_MEMORY_TAU = 1.5;

/**
 * Minimo che segue subito il valore quando scende e lo raggiunge piano quando sale.
 * `update` ritorna di quanto il valore è sopra il minimo (≥ 0).
 */
export class LeakyMin {
  private m = Number.NaN;

  constructor(public tau = GRIP_MEMORY_TAU) {}

  get value(): number {
    return this.m;
  }

  update(v: number, dt: number): number {
    if (!Number.isFinite(v)) return 0;
    if (!(this.m <= v)) {
      // primo valore o valore più basso: il minimo scende subito
      this.m = v;
      return 0;
    }
    const rise = v - this.m;
    this.m += rise * (1 - Math.exp(-Math.max(0, dt) / this.tau));
    return rise;
  }

  reset(): void {
    this.m = Number.NaN;
  }
}

/** Apertura media delle quattro dita lunghe (indice → mignolo): ~0,8 a pugno, ~1,5 a mano aperta. */
export function meanFingerExtension(f: Pick<HandFeatures, 'extension'>): number {
  const e = f.extension;
  return (e[1] + e[2] + e[3] + e[4]) / 4;
}

/**
 * Per una mano: scrive in `f.pinchRise` e `f.openRise` quanto si sono riaperti pizzico e dita.
 * Va chiamata una volta per frame in cui la mano è visibile. Se la mano sparisce per un attimo la memoria
 * resta: una mano che ricompare già aperta viene riconosciuta come "riaperta".
 */
export class GripMemory {
  private readonly pinch = new LeakyMin();
  private readonly open = new LeakyMin();

  apply(f: HandFeatures, dt: number): void {
    f.pinchRise = this.pinch.update(f.pinchRatio, dt);
    f.openRise = this.open.update(meanFingerExtension(f), dt);
  }

  reset(): void {
    this.pinch.reset();
    this.open.reset();
  }
}
