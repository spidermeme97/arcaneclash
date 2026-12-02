// Corpo a corpo ("Presa & Impatto"): combo, Scintilla, Eco. Puro e deterministico: il tempo arriva da
// fuori (passo fisso), niente orologio né caso. Il gioco chiama:
//   pressMelee  → il giocatore ha premuto "colpo" (tasto T, tasto centrale, jab con la mano)
//   tickMelee   → a ogni passo: fa partire impatti, Eco e colpi in coda
//   confirmImpact → dopo aver cercato i bersagli nel cono: se il colpo è andato a segno si apre la
//                   finestra della Scintilla e (terzo colpo) si arma l'Eco.
//
// Combo: leggero, leggero, pesante (MELEE_COMBO). Ogni colpo ha carica (windup) → impatto → recupero.
// Un colpo premuto durante il recupero parte appena finisce; finito il recupero, per MELEE_CHAIN_S
// il colpo successivo continua la combo, poi si ricomincia dal primo.
//
// Scintilla (colpo perfetto): dopo un impatto andato a segno, la finestra si apre dopo SPARK_DELAY_S e
// dura SPARK_WINDOW_S (di più con le mani). Il colpo successivo premuto DENTRO la finestra fa ×SPARK_MULT
// e restituisce vigore. Premere prima (spam) dà un colpo normale e azzera il "flusso"; fuori finestra
// nessuna penalità. Dopo una Scintilla, per SPARK_FLOW_S la finestra è più larga (flusso).
//
// Eco: il terzo colpo della combo, se va a segno, colpisce di nuovo dopo ECHO_DELAY_S.
import type { AuraKind, Combatant, EventSink } from './types';
import { removeAuraAt, removeAuras } from './auras';
import type { VigorState } from './vigor';
import { refundVigor, spendVigor, vigorDamageMult, vigorTimeMult } from './vigor';
import {
  ECHO_DELAY_S,
  ECHO_FRACTION,
  MELEE_CHAIN_S,
  MELEE_COMBO,
  SPARK_CAST_WINDOW_S,
  SPARK_DELAY_S,
  SPARK_FLOW_S,
  SPARK_FLOW_WIDEN,
  SPARK_MULT,
  SPARK_REFUND,
  SPARK_WINDOW_HANDS_S,
  SPARK_WINDOW_S,
} from './rules';

export type StrikeKind = 'light' | 'heavy';

/** Numeri di un colpo (danno, spinta in m/s, costo in vigore, tempi in secondi). */
export interface StrikeStats {
  damage: number;
  knockback: number;
  vigor: number;
  windup: number;
  recovery: number;
}

/** Regola speciale di un'arma: `nullify` toglie un'aura benefica al contatto, `breakShield` rompe gli scudi col colpo pesante. */
export type WeaponRule = 'nullify' | 'breakShield';

/** Ciò che il nucleo deve sapere di un'arma (la definizione completa sta nell'SDK). */
export interface MeleeWeaponStats {
  id: string;
  /** portata in metri */
  reach: number;
  /** semiampiezza del cono in gradi */
  arc: number;
  /** velocità: divide i tempi (0,8 = più lenta) */
  speed: number;
  /** moltiplicatore del costo in vigore */
  vigorMult: number;
  light: StrikeStats;
  heavy: StrikeStats;
  rule?: WeaponRule;
}

export interface Strike {
  /** posizione nella combo (0, 1, 2) */
  step: number;
  kind: StrikeKind;
  spark: boolean;
  winded: boolean;
  damage: number;
  knockback: number;
  startAt: number;
  impactAt: number;
  recoveryEnd: number;
  impacted: boolean;
}

export interface MeleeState {
  /** un colpo è in corso (carica o recupero) */
  active: boolean;
  /** colpo in corso (oggetto riusato) */
  strike: Strike;
  /** posizione nella combo del prossimo colpo, se arriva entro `chainUntil` */
  nextStep: number;
  chainUntil: number;
  /** colpo premuto durante il recupero (parte appena finisce) */
  queued: boolean;
  queuedSpark: boolean;
  /** finestra della Scintilla (tempo assoluto); -Infinity = chiusa */
  sparkFrom: number;
  sparkTo: number;
  /** fino a quando la finestra è più larga (flusso) */
  flowUntil: number;
  /** Eco in arrivo */
  echoAt: number;
  echoDamage: number;
  echoKnockback: number;
  echoStep: number;
  /** finestra più larga per l'input con le mani (latenza della camera) */
  hands: boolean;
}

export type MeleeEvent =
  | { type: 'swing'; step: number; kind: StrikeKind; spark: boolean; winded: boolean; cost: number }
  | { type: 'impact'; step: number; kind: StrikeKind; spark: boolean; winded: boolean; damage: number; knockback: number }
  | { type: 'echo'; step: number; damage: number; knockback: number };

export function createMelee(): MeleeState {
  return {
    active: false,
    strike: { step: 0, kind: 'light', spark: false, winded: false, damage: 0, knockback: 0, startAt: 0, impactAt: 0, recoveryEnd: 0, impacted: true },
    nextStep: 0,
    chainUntil: -Infinity,
    queued: false,
    queuedSpark: false,
    sparkFrom: -Infinity,
    sparkTo: -Infinity,
    flowUntil: -Infinity,
    echoAt: Infinity,
    echoDamage: 0,
    echoKnockback: 0,
    echoStep: 0,
    hands: false,
  };
}

export function resetMelee(st: MeleeState): void {
  const hands = st.hands;
  Object.assign(st, createMelee());
  st.hands = hands;
}

export function strikeStats(w: MeleeWeaponStats, kind: StrikeKind): StrikeStats {
  return kind === 'heavy' ? w.heavy : w.light;
}

/** La finestra della Scintilla è aperta ora. */
export function sparkOpen(st: MeleeState, now: number): boolean {
  return now >= st.sparkFrom && now <= st.sparkTo;
}

/**
 * Per l'indicatore: 0..1 avvicinamento alla finestra (dall'impatto all'apertura), 1 durante la finestra,
 * -1 se non c'è nessuna finestra in arrivo.
 */
export function sparkProgress(st: MeleeState, now: number): number {
  if (st.sparkFrom === -Infinity || now > st.sparkTo) return -1;
  if (now >= st.sparkFrom) return 1;
  const start = st.sparkFrom - SPARK_DELAY_S;
  return Math.max(0, Math.min(1, (now - start) / SPARK_DELAY_S));
}

function startStrike(st: MeleeState, w: MeleeWeaponStats, vigor: VigorState, now: number, spark: boolean, out: MeleeEvent[]): void {
  const step = now <= st.chainUntil ? st.nextStep : 0;
  const kind: StrikeKind = MELEE_COMBO[step] ?? 'light';
  const stats = strikeStats(w, kind);
  // l'affanno si guarda PRIMA di spendere: il colpo che ti svuota non è ancora debole
  const winded = vigor.winded;
  const timeMult = vigorTimeMult(vigor) / Math.max(0.1, w.speed);
  const cost = stats.vigor * w.vigorMult;
  const s = st.strike;
  s.step = step;
  s.kind = kind;
  s.spark = spark;
  s.winded = winded;
  s.damage = stats.damage * vigorDamageMult(vigor) * (spark ? SPARK_MULT : 1);
  s.knockback = stats.knockback * (spark ? 1.5 : 1) * (winded ? 0.6 : 1);
  s.startAt = now;
  s.impactAt = now + stats.windup * timeMult;
  s.recoveryEnd = s.impactAt + stats.recovery * timeMult;
  s.impacted = false;
  st.active = true;
  st.nextStep = (step + 1) % MELEE_COMBO.length;
  st.chainUntil = Infinity;
  st.queued = false;
  st.queuedSpark = false;
  st.sparkFrom = st.sparkTo = -Infinity;
  spendVigor(vigor, cost);
  if (spark) {
    refundVigor(vigor, SPARK_REFUND);
    st.flowUntil = now + SPARK_FLOW_S;
  }
  out.push({ type: 'swing', step, kind, spark, winded, cost });
}

/** Il giocatore ha premuto "colpo". */
export function pressMelee(st: MeleeState, w: MeleeWeaponStats, vigor: VigorState, now: number, out: MeleeEvent[]): void {
  const inWindow = sparkOpen(st, now);
  // troppo presto: c'era una finestra in arrivo ma non è ancora aperta (spam) → niente Scintilla, flusso perso
  const early = !inWindow && st.sparkFrom !== -Infinity && now < st.sparkFrom;
  if (early) st.flowUntil = -Infinity;
  if (st.active) {
    if (st.queued) return;
    st.queued = true;
    st.queuedSpark = inWindow;
    if (!inWindow) st.sparkFrom = st.sparkTo = -Infinity;
    return;
  }
  startStrike(st, w, vigor, now, inWindow, out);
}

/** Un passo: impatti, Eco, fine del recupero e colpi in coda. */
export function tickMelee(st: MeleeState, w: MeleeWeaponStats, vigor: VigorState, now: number, out: MeleeEvent[]): void {
  const s = st.strike;
  if (st.active && !s.impacted && now >= s.impactAt) {
    s.impacted = true;
    out.push({ type: 'impact', step: s.step, kind: s.kind, spark: s.spark, winded: s.winded, damage: s.damage, knockback: s.knockback });
  }
  if (now >= st.echoAt) {
    st.echoAt = Infinity;
    out.push({ type: 'echo', step: st.echoStep, damage: st.echoDamage, knockback: st.echoKnockback });
  }
  if (st.active && s.impacted && now >= s.recoveryEnd) {
    st.active = false;
    st.chainUntil = now + MELEE_CHAIN_S;
    if (st.queued) startStrike(st, w, vigor, now, st.queuedSpark, out);
  }
  // finestra scaduta senza colpi: si chiude
  if (st.sparkTo !== -Infinity && now > st.sparkTo) st.sparkFrom = st.sparkTo = -Infinity;
}

/**
 * Risultato dell'impatto appena emesso: `connected` se ha colpito almeno un bersaglio.
 * Un colpo a segno apre la finestra della Scintilla; il terzo colpo arma l'Eco.
 */
export function confirmImpact(st: MeleeState, connected: boolean, now: number): void {
  if (!connected) return;
  const s = st.strike;
  const base = st.hands ? SPARK_WINDOW_HANDS_S : SPARK_WINDOW_S;
  const width = base * (now < st.flowUntil ? SPARK_FLOW_WIDEN : 1);
  st.sparkFrom = now + SPARK_DELAY_S;
  st.sparkTo = st.sparkFrom + width;
  if (s.step === MELEE_COMBO.length - 1) {
    st.echoAt = now + ECHO_DELAY_S;
    st.echoDamage = s.damage * ECHO_FRACTION;
    st.echoKnockback = s.knockback * 0.5;
    st.echoStep = s.step;
  }
}

/** Avanzamento del colpo in corso per l'animazione: 0..1 carica, 1..2 recupero; -1 se fermo. */
export function strikePhase(st: MeleeState, now: number): number {
  if (!st.active) return -1;
  const s = st.strike;
  if (now < s.impactAt) return Math.max(0, (now - s.startAt) / Math.max(1e-3, s.impactAt - s.startAt));
  return 1 + Math.min(1, (now - s.impactAt) / Math.max(1e-3, s.recoveryEnd - s.impactAt));
}

// ───────────────────────────── geometria del colpo ─────────────────────────────

/**
 * Un bersaglio (vettore dal petto del giocatore al suo centro, raggio) sta nel cono del colpo?
 * `fx, fy, fz` è la direzione del colpo, normalizzata. Ritorna la distanza (≥ 0) o -1 se fuori.
 * Il raggio del bersaglio allarga sia la portata sia l'angolo (un bersaglio grosso si prende meglio).
 */
export function coneHit(
  dx: number, dy: number, dz: number,
  fx: number, fy: number, fz: number,
  reach: number, arcDeg: number, radius: number,
): number {
  const dist = Math.hypot(dx, dy, dz);
  if (dist > reach + radius) return -1;
  if (dist < 1e-4) return 0;
  const cos = (dx * fx + dy * fy + dz * fz) / dist;
  const angle = Math.acos(Math.max(-1, Math.min(1, cos)));
  const allowance = (arcDeg * Math.PI) / 180 + Math.atan2(radius, dist);
  return angle <= allowance ? dist : -1;
}

// ───────────────────────────── regole delle armi ─────────────────────────────

/** Aure benefiche che la Lama del Vuoto può togliere, in ordine di priorità. */
const NULLIFIABLE: readonly AuraKind[] = ['absorb', 'haste', 'hot', 'manaRegen'];

/** Regola `nullify`: toglie UN'aura benefica (prima gli scudi). Ritorna il tipo tolto o null. */
export function nullifyOneAura(c: Combatant, out: EventSink): AuraKind | null {
  for (const kind of NULLIFIABLE) {
    for (let i = c.auras.length - 1; i >= 0; i--) {
      if (c.auras[i]!.kind === kind) {
        removeAuraAt(c, i, 'broken', out);
        return kind;
      }
    }
  }
  return null;
}

/** Regola `breakShield` (colpo pesante): rompe tutti gli scudi assorbenti. Ritorna quanti. */
export function breakShields(c: Combatant, out: EventSink): number {
  return removeAuras(c, 'absorb', 'broken', out);
}

/** La regola dell'arma vale per questo colpo? (`breakShield` solo sul pesante, `nullify` sempre) */
export function ruleApplies(w: MeleeWeaponStats, kind: StrikeKind): boolean {
  if (!w.rule) return false;
  return w.rule === 'nullify' || kind === 'heavy';
}

// ───────────────────────────── Scintilla sugli incantesimi caricati ─────────────────────────────

/** Rilascio a tempo: entro `window` secondi da quando la carica è diventata piena. */
export function chargeSpark(fullAt: number, releaseAt: number, window = SPARK_CAST_WINDOW_S): boolean {
  return fullAt !== -Infinity && releaseAt >= fullAt && releaseAt - fullAt <= window;
}
