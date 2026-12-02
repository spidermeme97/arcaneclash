// Intonazione: regole pure (deterministiche, il tempo arriva da fuori in secondi).
//
// Con le mani: una catena di segni DIVERSI, ognuno entro `signGapS` dal rilascio del precedente.
//   2 segni = livello 1 · 3 segni = livello 2 · 3 segni con l'ultimo tenuto `sealHoldS` = livello 3.
// Con la tastiera: H tenuto; più a lungo = livello più alto (soglie `holdLevelS`), vale al rilascio.
// Il livello pronto vale per il PROSSIMO lancio (×mult), poi si consuma. Si perde se il giocatore viene
// colpito (tutto: livello pronto, catena e H tenuto) o se resta inutilizzato per `readyS` secondi.
import { CHANT_RULES, type ChantRules } from './rules';

export type ChantLevel = 0 | 1 | 2 | 3;

/** Cosa è successo (per HUD e suoni). */
export type ChantChange = 'none' | 'up' | 'lost' | 'expired';

export interface ChantState {
  /** livello pronto per il prossimo lancio */
  ready: ChantLevel;
  /** quando il livello pronto è stato raggiunto (per la scadenza) */
  readyAt: number;
  /** segni nella catena in corso (0..3) */
  chain: number;
  /** ultimo segno della catena ('' = nessuno) */
  lastSign: string;
  /** ultimo segno mostrato o rilasciato (per la finestra tra un segno e l'altro) */
  lastEventAt: number;
  /** l'ultimo segno è ancora tenuto */
  signHeld: boolean;
  /** quando è comparso l'ultimo segno */
  signAt: number;
  /** H tenuto */
  holding: boolean;
  holdStart: number;
}

export function createChant(): ChantState {
  return { ready: 0, readyAt: 0, chain: 0, lastSign: '', lastEventAt: 0, signHeld: false, signAt: 0, holding: false, holdStart: 0 };
}

/** Tutto a zero (senza dire perché: chi chiama lo sa). */
export function resetChant(s: ChantState): void {
  s.ready = 0;
  s.readyAt = 0;
  s.chain = 0;
  s.lastSign = '';
  s.lastEventAt = 0;
  s.signHeld = false;
  s.signAt = 0;
  s.holding = false;
  s.holdStart = 0;
}

/** Livello dato da una catena di segni (senza sigillo). */
export function chainLevel(chain: number): ChantLevel {
  return chain >= 3 ? 2 : chain === 2 ? 1 : 0;
}

/** Livello dato da H tenuto per `heldS` secondi. */
export function holdLevel(heldS: number, r: ChantRules = CHANT_RULES): ChantLevel {
  const [a, b, c] = r.holdLevelS;
  return heldS >= c ? 3 : heldS >= b ? 2 : heldS >= a ? 1 : 0;
}

/** Moltiplicatore della potenza per un livello. */
export function chantMultiplier(level: ChantLevel, r: ChantRules = CHANT_RULES): number {
  return r.mult[level];
}

/** Porta il livello pronto a `level` se è più alto; uno uguale rinnova la scadenza. */
function raise(s: ChantState, level: ChantLevel, now: number): ChantChange {
  if (level <= 0) return 'none';
  if (level > s.ready) {
    s.ready = level;
    s.readyAt = now;
    return 'up';
  }
  if (level === s.ready) s.readyAt = now;
  return 'none';
}

/** Un segno è comparso. Lo stesso segno ripetuto non allunga la catena. */
export function chantSign(s: ChantState, signId: string, now: number, r: ChantRules = CHANT_RULES): ChantChange {
  // catena scaduta: si riparte da questo segno
  if (s.chain > 0 && !s.signHeld && now - s.lastEventAt > r.signGapS) {
    s.chain = 0;
    s.lastSign = '';
  }
  s.signHeld = true;
  s.lastEventAt = now;
  if (s.chain > 0 && signId === s.lastSign) return 'none';
  s.chain = Math.min(3, s.chain + 1);
  s.lastSign = signId;
  s.signAt = now;
  return raise(s, chainLevel(s.chain), now);
}

/** Il segno tenuto è stato rilasciato: da qui parte la finestra per il successivo. */
export function chantSignRelease(s: ChantState, now: number): void {
  if (!s.signHeld) return;
  s.signHeld = false;
  s.lastEventAt = now;
}

export function chantHoldBegin(s: ChantState, now: number): void {
  if (s.holding) return;
  s.holding = true;
  s.holdStart = now;
}

/** H rilasciato: il livello raggiunto diventa pronto. */
export function chantHoldEnd(s: ChantState, now: number, r: ChantRules = CHANT_RULES): ChantChange {
  if (!s.holding) return 'none';
  s.holding = false;
  return raise(s, holdLevel(now - s.holdStart, r), now);
}

/** Passo del tempo: sigillo, catena scaduta, livello pronto scaduto. */
export function chantTick(s: ChantState, now: number, r: ChantRules = CHANT_RULES): ChantChange {
  let change: ChantChange = 'none';
  if (s.chain >= 3 && s.signHeld && now - s.signAt >= r.sealHoldS) change = raise(s, 3, now);
  if (s.chain > 0 && !s.signHeld && now - s.lastEventAt > r.signGapS) {
    s.chain = 0;
    s.lastSign = '';
  }
  if (s.ready > 0 && now - s.readyAt > r.readyS) {
    s.ready = 0;
    change = 'expired';
  }
  return change;
}

/** Il giocatore è stato colpito: l'intonazione (pronta o in corso) si perde. */
export function chantInterrupt(s: ChantState): ChantChange {
  const active = s.ready > 0 || s.chain > 0 || s.holding;
  if (!active) return 'none';
  resetChant(s);
  return 'lost';
}

/**
 * Un lancio del giocatore: consuma il livello pronto (vale solo per QUESTO lancio) e azzera la catena.
 * H ancora tenuto non viene consumato: vale al rilascio, per il lancio dopo.
 */
export function chantConsume(s: ChantState): ChantLevel {
  const level = s.ready;
  s.ready = 0;
  s.chain = 0;
  s.lastSign = '';
  return level;
}

/** Livello che si sta preparando (non ancora pronto): H tenuto o catena di segni. */
export function chantPending(s: ChantState, now: number, r: ChantRules = CHANT_RULES): ChantLevel {
  const h = s.holding ? holdLevel(now - s.holdStart, r) : 0;
  return h > s.ready ? h : 0;
}

/**
 * Riempimento della barra 0..1: il livello pronto in terzi; con H tenuto, l'avanzamento verso il livello 3;
 * un solo segno mostrato vale un piccolo anticipo.
 */
export function chantFill(s: ChantState, now: number, r: ChantRules = CHANT_RULES): number {
  let v = s.ready / 3;
  if (s.holding) v = Math.max(v, Math.min(1, (now - s.holdStart) / r.holdLevelS[2]));
  if (s.chain === 1) v = Math.max(v, 1 / 6);
  if (s.chain >= 3 && s.signHeld && s.ready < 3) v = Math.max(v, 2 / 3 + Math.min(1, (now - s.signAt) / r.sealHoldS) / 3);
  return v;
}
