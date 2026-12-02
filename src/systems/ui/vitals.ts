// Logica PURA dei segnali vitali del HUD (niente DOM): vignetta della vita bassa, soglie del mana,
// icone delle aure, enfasi dei colpi grossi. Separata dal disegno così si testa da sola
// (lo schema "core puro + painter" del HUD di world-of-claudecraft).

/** Sotto questa frazione di vita compare la vignetta rossa. */
export const LOW_HP = 0.35;
/** Opacità massima (vicino a zero): il mondo deve restare leggibile. */
const VIGNETTE_PEAK = 0.6;
/** Battiti al secondo della pulsazione: lenta alla soglia, veloce vicino alla morte. */
const PULSE_SLOW_HZ = 0.7;
const PULSE_FAST_HZ = 2.2;

export interface Vignette {
  /** 0 = nascosta */
  opacity: number;
  /** frequenza della pulsazione in Hz (0 se nascosta) */
  hz: number;
}

export function lowHealthVignette(hpFraction: number): Vignette {
  const f = Math.max(0, Math.min(1, hpFraction));
  if (f >= LOW_HP || f <= 0) return { opacity: 0, hz: 0 };
  const k = 1 - f / LOW_HP; // 0 alla soglia, 1 vicino a zero
  return { opacity: VIGNETTE_PEAK * (0.35 + 0.65 * k), hz: PULSE_SLOW_HZ + (PULSE_FAST_HZ - PULSE_SLOW_HZ) * k };
}

/** Sotto questa frazione di mana la barra pulsa. */
export const LOW_MANA = 0.25;
export const isLowMana = (manaFraction: number): boolean => manaFraction < LOW_MANA;

/** Icona di ogni tipo di aura (id in gameIcons.ts): piccole icone sotto le barre della vita. */
export const AURA_ICON: Readonly<Record<string, string>> = {
  dot: 'aura-dot',
  hot: 'aura-hot',
  slow: 'aura-slow',
  haste: 'aura-haste',
  root: 'aura-root',
  stun: 'aura-stun',
  silence: 'aura-silence',
  absorb: 'aura-absorb',
  vulnerable: 'aura-vulnerable',
  manaRegen: 'aura-manaRegen',
};

const BUFFS = new Set(['hot', 'haste', 'absorb', 'manaRegen']);
/** Buono (bordo verde) o cattivo (bordo rosso) per chi lo porta. */
export const auraTone = (kind: string): 'buff' | 'debuff' => (BUFFS.has(kind) ? 'buff' : 'debuff');

/**
 * Colpi "grossi": un colpo è grosso se vale almeno RATIO volte la media dei TUOI colpi recenti,
 * non un numero fisso (così funziona con incantesimi deboli e forti; idea di fct_emphasis di WoC).
 */
export class HitEmphasis {
  static readonly RATIO = 1.6;
  static readonly WARMUP = 4;
  private avg = 0;
  private n = 0;

  /** Registra un colpo e dice se è grosso rispetto alla media precedente. */
  observe(amount: number): boolean {
    if (!(amount > 0)) return false;
    const big = this.n >= HitEmphasis.WARMUP && amount >= this.avg * HitEmphasis.RATIO;
    this.n++;
    // media mobile esponenziale: si adatta se cambi incantesimi
    const k = this.n < 8 ? 1 / this.n : 0.15;
    this.avg += (amount - this.avg) * k;
    return big;
  }

  reset(): void {
    this.avg = 0;
    this.n = 0;
  }
}
