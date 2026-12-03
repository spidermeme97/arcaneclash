// Diagnosi delle mani perse: quante volte una mano agganciata sparisce, per quanto, e con che probabile causa.
// Serve a capire dalle registrazioni dei giocatori perché la mano si perde (bordo dell'inquadratura,
// movimento troppo veloce, mano lontana) e a misurare se una correzione aiuta davvero.

export type LossCause = 'edge' | 'fast' | 'far' | 'other';

/** cosa si sapeva della mano nell'ultimo frame in cui si vedeva */
export interface LastSeenHand {
  /** palmo nell'immagine specchiata, 0..1 */
  x: number;
  y: number;
  /** velocità del palmo in mani al secondo */
  speed: number;
  /** dimensione rispetto alla calibrazione (1 = come in calibrazione) */
  depth: number;
}

/** margine dell'immagine (0..1) entro cui una perdita conta come "uscita dal bordo" */
const EDGE = 0.08;
/** sopra questa velocità (mani/s) la perdita conta come "movimento veloce" */
const FAST = 3;
/** sotto questa dimensione relativa la mano è "lontana" */
const FAR = 0.65;
/** buchi più corti di così sono "sfarfallii" (il gioco li copre) */
export const SHORT_GAP_MS = 300;

export function lossCause(h: LastSeenHand): LossCause {
  if (h.x < EDGE || h.x > 1 - EDGE || h.y < EDGE || h.y > 1 - EDGE) return 'edge';
  if (h.speed > FAST) return 'fast';
  if (h.depth < FAR) return 'far';
  return 'other';
}

export interface LossSummary {
  /** perdite totali di una mano agganciata */
  losses: number;
  /** di cui sfarfallii (< SHORT_GAP_MS) */
  short: number;
  /** buco più lungo prima di ritrovarla (ms) */
  longestMs: number;
  byCause: Record<LossCause, number>;
  /** perdite al minuto da quando si conta */
  perMinute: number;
}

export class LossTracker {
  private losses = 0;
  private short = 0;
  private longestMs = 0;
  private readonly byCause: Record<LossCause, number> = { edge: 0, fast: 0, far: 0, other: 0 };
  private lostAt = -1;
  private since = -1;

  /** una mano agganciata è appena sparita (t in ms) */
  lost(h: LastSeenHand, t: number): void {
    if (this.since < 0) this.since = t;
    this.losses++;
    this.byCause[lossCause(h)]++;
    this.lostAt = t;
  }

  /** la mano è ricomparsa (t in ms) */
  found(t: number): void {
    if (this.since < 0) this.since = t;
    if (this.lostAt < 0) return;
    const gap = t - this.lostAt;
    this.lostAt = -1;
    if (gap < SHORT_GAP_MS) this.short++;
    if (gap > this.longestMs) this.longestMs = gap;
  }

  reset(): void {
    this.losses = 0;
    this.short = 0;
    this.longestMs = 0;
    this.byCause.edge = this.byCause.fast = this.byCause.far = this.byCause.other = 0;
    this.lostAt = -1;
    this.since = -1;
  }

  summary(now: number): LossSummary {
    const mins = this.since < 0 ? 0 : (now - this.since) / 60000;
    return {
      losses: this.losses,
      short: this.short,
      longestMs: Math.round(this.longestMs),
      byCause: { ...this.byCause },
      perMinute: mins > 0.05 ? this.losses / mins : 0,
    };
  }
}
