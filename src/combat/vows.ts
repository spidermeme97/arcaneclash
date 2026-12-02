// Patti: una rinuncia in cambio di potenza. Regole pure; i patti sono dati (content/vows).
//   forbids: cosa il giocatore non può più usare (scudo, respiro, scatto)
//   power:   moltiplicatore costante della potenza
//   patience: se dall'ultimo lancio sono passati almeno `waitS` secondi il lancio vale `mult`, altrimenti `penalty`
import { VOW_POWER_MAX, VOW_POWER_MIN } from './rules';

export type VowForbid = 'shield' | 'breath';

export interface VowTerms {
  forbids: readonly VowForbid[];
  power: number;
  patience?: { waitS: number; mult: number; penalty: number } | undefined;
}

export const NO_VOW: VowTerms = { forbids: [], power: 1 };

const clamp = (v: number) => Math.max(VOW_POWER_MIN, Math.min(VOW_POWER_MAX, v));

/** Moltiplicatore del lancio sotto questo patto. `sinceLastCast` = secondi dall'ultimo lancio del giocatore. */
export function vowPower(v: VowTerms, sinceLastCast: number): number {
  let m = v.power;
  if (v.patience) m *= sinceLastCast >= v.patience.waitS ? v.patience.mult : v.patience.penalty;
  return clamp(m);
}

export function vowForbids(v: VowTerms, what: VowForbid): boolean {
  return v.forbids.includes(what);
}
