// Vigore: la seconda risorsa del giocatore (corpo a corpo, armi, scatto).
// Puro e deterministico: il tempo arriva da fuori (passo fisso), niente orologio né caso.
//   · si spende con pugni, colpi d'arma e scatti;
//   · torna a salire solo dopo un breve ritardo dall'ultima spesa (chi picchia a raffica resta senza fiato);
//   · sotto una soglia si è in "affanno": niente colpi, scatti né corsa (vigorAllows); se ne esce solo risalendo oltre una
//     seconda soglia più alta (isteresi).
import {
  VIGOR_MAX,
  VIGOR_REGEN,
  VIGOR_REGEN_DELAY,
  VIGOR_WINDED_DAMAGE,
  VIGOR_WINDED_ENTER,
  VIGOR_WINDED_EXIT,
  VIGOR_WINDED_SLOW,
} from './rules';

export interface VigorState {
  value: number;
  max: number;
  /** vigore al secondo a regime */
  regen: number;
  /** secondi dall'ultima spesa */
  sinceSpend: number;
  /** in affanno: colpi deboli e lenti */
  winded: boolean;
}

export interface VigorOptions {
  max?: number;
  regen?: number;
}

export function createVigor(o: VigorOptions = {}): VigorState {
  const max = o.max ?? VIGOR_MAX;
  return { value: max, max, regen: o.regen ?? VIGOR_REGEN, sinceSpend: VIGOR_REGEN_DELAY, winded: false };
}

/** Vigore pieno (nuovo round, rinascita). */
export function resetVigor(v: VigorState): void {
  v.value = v.max;
  v.sinceSpend = VIGOR_REGEN_DELAY;
  v.winded = false;
}

function updateWinded(v: VigorState): void {
  if (!v.winded && v.value < VIGOR_WINDED_ENTER) v.winded = true;
  else if (v.winded && v.value >= VIGOR_WINDED_EXIT) v.winded = false;
}

/** C'è abbastanza vigore per un'azione che lo richiede tutto (es. lo scatto). */
export function canAfford(v: VigorState, cost: number): boolean {
  return cost <= 0 || v.value >= cost;
}

/**
 * Spende vigore. I colpi si possono SEMPRE dare (anche a secco: in affanno), quindi la spesa
 * non fallisce: il vigore scende al massimo a zero. Per le azioni che richiedono il vigore
 * (lo scatto) usare prima `canAfford`.
 */
export function spendVigor(v: VigorState, cost: number): void {
  if (cost <= 0) return;
  v.value = Math.max(0, v.value - cost);
  v.sinceSpend = 0;
  updateWinded(v);
}

/**
 * L'azione è permessa? Senza fiato (in affanno) non si colpisce, non si scatta e non si corre:
 * si torna a farlo solo risalendo oltre la soglia d'uscita. `cost` = vigore richiesto in più (scatto).
 */
export function vigorAllows(v: VigorState, cost = 0): boolean {
  return !v.winded && canAfford(v, cost);
}

/** Spesa continua (corsa): `perS` al secondo per `dt` secondi. */
export function drainVigor(v: VigorState, perS: number, dt: number): void {
  spendVigor(v, perS * dt);
}

/** Restituisce vigore (Scintilla). Non azzera il ritardo della rigenerazione. */
export function refundVigor(v: VigorState, amount: number): void {
  if (amount <= 0) return;
  v.value = Math.min(v.max, v.value + amount);
  updateWinded(v);
}

/** Un passo: rigenerazione (solo dopo il ritardo) e stato di affanno. */
export function tickVigor(v: VigorState, dt: number): void {
  v.sinceSpend += dt;
  if (v.sinceSpend >= VIGOR_REGEN_DELAY && v.value < v.max) v.value = Math.min(v.max, v.value + v.regen * dt);
  updateWinded(v);
}

export function vigorFraction(v: VigorState): number {
  return v.max > 0 ? Math.max(0, Math.min(1, v.value / v.max)) : 0;
}

/** Moltiplicatore del danno dei colpi (affanno = colpi deboli). */
export function vigorDamageMult(v: VigorState): number {
  return v.winded ? VIGOR_WINDED_DAMAGE : 1;
}

/** Moltiplicatore dei tempi dei colpi (affanno = colpi lenti). */
export function vigorTimeMult(v: VigorState): number {
  return v.winded ? VIGOR_WINDED_SLOW : 1;
}
