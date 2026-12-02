// Santuario (il "dominio") e Cerchio Minimo: regole PURE e deterministiche.
// Niente three, niente orologio di sistema, niente Math.random: il tempo arriva da fuori (passo fisso).
//
//  · Risonanza 0..1 per mago: si carica infliggendo e subendo danno (non durante il proprio santuario).
//  · Santuario: solo con Risonanza piena, fuori dall'esaurimento, né storditi né silenziati. Zona fissa
//    (semisfera di raggio DOMAIN_RADIUS attorno al punto di attivazione) per DOMAIN_DURATION_S secondi;
//    durante il santuario la Risonanza è il "carburante" residuo e cala fino a zero.
//  · Colpo garantito: ogni lancio del proprietario colpisce TUTTI i bersagli ostili dentro la zona con
//    DOMAIN_SURE_HIT_DAMAGE × potenza del lancio (al massimo uno ogni DOMAIN_SURE_HIT_GAP_S secondi),
//    tranne chi sta dentro un Cerchio Minimo. Sospeso durante uno scontro tra santuari.
//  · Esaurimento: alla fine il proprietario è silenziato per DOMAIN_BURNOUT_S (doppio se perde lo scontro).
//  · Scontro: due zone attive che si sovrappongono tirano una fune (−1..1). La spingono la Risonanza residua
//    (chi ha attivato dopo ne ha di più), i lanci e il danno inflitto all'avversario. Arrivati a ±1, o allo
//    scadere, chi perde vede crollare il suo santuario.
//  · Cerchio Minimo: bolla piccola attorno a chi la usa, a tempo e con ricarica; annulla il colpo garantito
//    su chi ci sta dentro, ma rallenta molto chi la usa.
import type { AuraSpec, Combatant, EventSink } from './types';
import { applyAura, isSilenced, isStunned } from './auras';
import {
  DOMAIN_BURNOUT_S,
  DOMAIN_CLASH_CAST_PUSH,
  DOMAIN_CLASH_DAMAGE_PUSH,
  DOMAIN_CLASH_MAX_S,
  DOMAIN_CLASH_RES_DRIFT,
  DOMAIN_DURATION_S,
  DOMAIN_RADIUS,
  DOMAIN_RES_PER_DEALT,
  DOMAIN_RES_PER_TAKEN,
  DOMAIN_SURE_HIT_DAMAGE,
  DOMAIN_SURE_HIT_GAP_S,
  MINIMAL_CIRCLE_COOLDOWN_S,
  MINIMAL_CIRCLE_RADIUS,
  MINIMAL_CIRCLE_S,
  MINIMAL_CIRCLE_SLOW,
} from './rules';

export type DomainPhase = 'idle' | 'active' | 'burnout';

export interface DomainClash {
  a: DomainState;
  b: DomainState;
  /** fune: +1 vince `a`, −1 vince `b` */
  tug: number;
  /** secondi dall'inizio dello scontro */
  elapsed: number;
  /** lanci e colpi messi a segno durante lo scontro */
  hitsA: number;
  hitsB: number;
}

export interface DomainState {
  /** id del mago (combattente) */
  id: string;
  /** 0..1; durante il santuario è la frazione di durata rimasta */
  resonance: number;
  phase: DomainPhase;
  /** secondi rimasti nella fase corrente (active / burnout) */
  timer: number;
  /** durata totale della fase corrente */
  phaseLength: number;
  /** centro della zona (a terra) e raggio */
  cx: number;
  cy: number;
  cz: number;
  radius: number;
  /** secondi prima del prossimo colpo garantito possibile */
  sureHitWait: number;
  clash: DomainClash | null;
  /** Cerchio Minimo: secondi rimasti (0 = spento), ricarica rimasta, centro (segue il mago) */
  circleTimer: number;
  circleCooldown: number;
  circleX: number;
  circleY: number;
  circleZ: number;
}

export type DomainDenied = 'dead' | 'active' | 'burnout' | 'stunned' | 'silenced' | 'resonance';
export type CircleDenied = 'dead' | 'stunned' | 'active' | 'cooldown';
export type DomainEndReason = 'expired' | 'clash-lost' | 'death';

export type DomainEvent =
  | { type: 'domain.ready'; id: string }
  | { type: 'domain.activated'; id: string }
  | { type: 'domain.ended'; id: string; reason: DomainEndReason; burnout: number }
  | { type: 'domain.recovered'; id: string }
  | { type: 'clash.started'; a: string; b: string }
  | { type: 'clash.resolved'; winner: string | null; loser: string | null }
  | { type: 'circle.started'; id: string }
  | { type: 'circle.ended'; id: string };

export type DomainSink = DomainEvent[];

export function createDomainState(id: string): DomainState {
  return {
    id,
    resonance: 0,
    phase: 'idle',
    timer: 0,
    phaseLength: 0,
    cx: 0,
    cy: 0,
    cz: 0,
    radius: DOMAIN_RADIUS,
    sureHitWait: 0,
    clash: null,
    circleTimer: 0,
    circleCooldown: 0,
    circleX: 0,
    circleY: 0,
    circleZ: 0,
  };
}

/** Tutto a zero (nuovo round, cambio modalità). Lo scontro va tolto dalla lista da chi la possiede. */
export function resetDomainState(st: DomainState): void {
  st.resonance = 0;
  st.phase = 'idle';
  st.timer = 0;
  st.phaseLength = 0;
  st.sureHitWait = 0;
  st.clash = null;
  st.circleTimer = 0;
  st.circleCooldown = 0;
}

// ───────── Risonanza ─────────

/** Danno inflitto (`dealt`) o subito (`taken`): carica la Risonanza, solo fuori dal santuario e dall'esaurimento. */
export function gainResonance(st: DomainState, kind: 'dealt' | 'taken', amount: number, out: DomainSink): void {
  if (st.phase !== 'idle' || !(amount > 0) || st.resonance >= 1) return;
  const k = kind === 'dealt' ? DOMAIN_RES_PER_DEALT : DOMAIN_RES_PER_TAKEN;
  st.resonance = Math.min(1, st.resonance + amount * k);
  if (st.resonance >= 1) out.push({ type: 'domain.ready', id: st.id });
}

// ───────── Santuario ─────────

/** Motivo per cui il Santuario non parte (null = si può). `c` è il combattente del mago, se c'è. */
export function checkDomain(st: DomainState, c: Combatant | null): DomainDenied | null {
  if (c && !c.alive) return 'dead';
  if (st.phase === 'active') return 'active';
  if (st.phase === 'burnout') return 'burnout';
  if (c && isStunned(c)) return 'stunned';
  if (c && isSilenced(c)) return 'silenced';
  if (st.resonance < 1) return 'resonance';
  return null;
}

/** Apre il santuario in (x, y, z). Va chiamata solo dopo un checkDomain riuscito. */
export function activateDomain(st: DomainState, x: number, y: number, z: number, out: DomainSink): void {
  st.phase = 'active';
  st.timer = st.phaseLength = DOMAIN_DURATION_S;
  st.resonance = 1;
  st.cx = x;
  st.cy = y;
  st.cz = z;
  st.radius = DOMAIN_RADIUS;
  st.sureHitWait = 0;
  st.clash = null;
  out.push({ type: 'domain.activated', id: st.id });
}

/** Il punto è dentro la zona attiva di questo santuario (semisfera: distanza dal centro a terra). */
export function inDomain(st: DomainState, x: number, y: number, z: number): boolean {
  if (st.phase !== 'active') return false;
  const dx = x - st.cx;
  const dy = y - st.cy;
  const dz = z - st.cz;
  return dx * dx + dy * dy + dz * dz < st.radius * st.radius;
}

/** Il colpo garantito vale adesso (santuario attivo e non conteso da uno scontro). */
export function sureHitOn(st: DomainState): boolean {
  return st.phase === 'active' && st.clash === null;
}

/**
 * Un lancio del proprietario: true se fa scattare il colpo garantito (e ne consuma il ritmo).
 * Al massimo un colpo garantito ogni DOMAIN_SURE_HIT_GAP_S secondi: il danno al secondo resta limitato.
 */
export function takeSureHit(st: DomainState): boolean {
  if (!sureHitOn(st) || st.sureHitWait > 0) return false;
  st.sureHitWait = DOMAIN_SURE_HIT_GAP_S;
  return true;
}

/** Danno del colpo garantito per un lancio di questa potenza. */
export function sureHitDamage(power: number): number {
  return DOMAIN_SURE_HIT_DAMAGE * Math.max(0, power);
}

/**
 * Chiude il santuario e fa partire l'esaurimento (`burnoutMult` × DOMAIN_BURNOUT_S).
 * Ritorna i secondi di esaurimento. Non tocca la lista degli scontri.
 */
export function endDomain(st: DomainState, reason: DomainEndReason, out: DomainSink, burnoutMult = 1): number {
  const burnout = reason === 'death' ? 0 : DOMAIN_BURNOUT_S * burnoutMult;
  st.clash = null;
  st.resonance = 0;
  if (burnout > 0) {
    st.phase = 'burnout';
    st.timer = st.phaseLength = burnout;
  } else {
    st.phase = 'idle';
    st.timer = st.phaseLength = 0;
  }
  out.push({ type: 'domain.ended', id: st.id, reason, burnout });
  return burnout;
}

/** Aura dell'esaurimento: silenzio (niente lanci). */
export function burnoutAura(seconds: number): AuraSpec {
  return { id: 'domain-burnout', kind: 'silence', duration: seconds, value: 0, unique: true, school: 'arcane' };
}

/**
 * Applica l'esaurimento al combattente. È un costo, non un controllo dell'avversario: niente ritorni
 * decrescenti (né subiti né consumati), quindi dura sempre i secondi previsti.
 */
export function applyBurnout(c: Combatant, seconds: number, now: number, out: EventSink): void {
  if (seconds <= 0) return;
  const dr = c.dr.silence;
  const level = dr.level;
  const resetAt = dr.resetAt;
  dr.level = 0;
  dr.resetAt = 0;
  applyAura(c, burnoutAura(seconds), c.id, 'domain', now, out);
  dr.level = level;
  dr.resetAt = resetAt;
}

// ───────── Cerchio Minimo ─────────

export function checkCircle(st: DomainState, c: Combatant | null): CircleDenied | null {
  if (c && !c.alive) return 'dead';
  if (c && isStunned(c)) return 'stunned';
  if (st.circleTimer > 0) return 'active';
  if (st.circleCooldown > 0) return 'cooldown';
  return null;
}

/** Apre il Cerchio Minimo attorno a (x, y, z). Va chiamata solo dopo un checkCircle riuscito. */
export function activateCircle(st: DomainState, x: number, y: number, z: number, out: DomainSink): void {
  st.circleTimer = MINIMAL_CIRCLE_S;
  st.circleCooldown = MINIMAL_CIRCLE_COOLDOWN_S;
  st.circleX = x;
  st.circleY = y;
  st.circleZ = z;
  out.push({ type: 'circle.started', id: st.id });
}

/** Rallentamento forte di chi usa il Cerchio Minimo. */
export function circleSlowAura(): AuraSpec {
  return { id: 'minimal-circle', kind: 'slow', duration: MINIMAL_CIRCLE_S, value: MINIMAL_CIRCLE_SLOW, unique: true, school: 'arcane' };
}

export function inCircle(st: DomainState, x: number, y: number, z: number): boolean {
  if (st.circleTimer <= 0) return false;
  const dx = x - st.circleX;
  const dy = y - st.circleY;
  const dz = z - st.circleZ;
  return dx * dx + dy * dy + dz * dz < MINIMAL_CIRCLE_RADIUS * MINIMAL_CIRCLE_RADIUS;
}

/** Il punto è protetto dal colpo garantito (dentro un qualsiasi Cerchio Minimo acceso). */
export function shieldedFromSureHit(states: readonly DomainState[], x: number, y: number, z: number): boolean {
  for (const st of states) if (inCircle(st, x, y, z)) return true;
  return false;
}

// ───────── scontro tra santuari ─────────

/** Le due zone si toccano. */
export function domainsOverlap(a: DomainState, b: DomainState): boolean {
  const dx = a.cx - b.cx;
  const dy = a.cy - b.cy;
  const dz = a.cz - b.cz;
  const r = a.radius + b.radius;
  return dx * dx + dy * dy + dz * dz < r * r;
}

function push(clash: DomainClash, st: DomainState, amount: number): void {
  clash.tug = Math.max(-1, Math.min(1, clash.tug + (st === clash.a ? amount : -amount)));
}

/** Un lancio di un mago in scontro spinge la fune dalla sua parte (× potenza del lancio). */
export function clashCast(st: DomainState, power: number): void {
  const c = st.clash;
  if (!c) return;
  push(c, st, DOMAIN_CLASH_CAST_PUSH * Math.max(0, power));
  if (st === c.a) c.hitsA++;
  else c.hitsB++;
}

/** Danno inflitto da `source` al suo avversario di scontro: spinge la fune. */
export function clashDamage(source: DomainState, target: DomainState, amount: number): void {
  const c = source.clash;
  if (!c || target.clash !== c || source === target || !(amount > 0)) return;
  push(c, source, DOMAIN_CLASH_DAMAGE_PUSH * amount);
  if (source === c.a) c.hitsA++;
  else c.hitsB++;
}

/**
 * Verdetto deterministico: chi ha la fune dalla sua parte; a parità chi ha colpito di più;
 * poi chi ha più Risonanza residua; parità perfetta = nessun vincitore (crollano entrambi).
 */
export function clashVerdict(c: DomainClash): DomainState | null {
  if (c.tug > 0) return c.a;
  if (c.tug < 0) return c.b;
  if (c.hitsA !== c.hitsB) return c.hitsA > c.hitsB ? c.a : c.b;
  if (c.a.resonance !== c.b.resonance) return c.a.resonance > c.b.resonance ? c.a : c.b;
  return null;
}

function resolveClash(c: DomainClash, clashes: DomainClash[], out: DomainSink): void {
  const i = clashes.indexOf(c);
  if (i >= 0) clashes.splice(i, 1);
  const winner = clashVerdict(c);
  c.a.clash = null;
  c.b.clash = null;
  if (winner) {
    const loser = winner === c.a ? c.b : c.a;
    out.push({ type: 'clash.resolved', winner: winner.id, loser: loser.id });
    endDomain(loser, 'clash-lost', out, 2);
  } else {
    out.push({ type: 'clash.resolved', winner: null, loser: null });
    endDomain(c.a, 'clash-lost', out, 2);
    endDomain(c.b, 'clash-lost', out, 2);
  }
}

/** Il mago muore: il suo santuario sparisce (senza esaurimento) e l'eventuale scontro va all'avversario. */
export function collapseOnDeath(st: DomainState, clashes: DomainClash[], out: DomainSink): void {
  const c = st.clash;
  if (c) {
    const i = clashes.indexOf(c);
    if (i >= 0) clashes.splice(i, 1);
    const other = c.a === st ? c.b : c.a;
    c.a.clash = null;
    c.b.clash = null;
    out.push({ type: 'clash.resolved', winner: other.id, loser: st.id });
  }
  if (st.phase === 'active') endDomain(st, 'death', out);
  if (st.circleTimer > 0) {
    st.circleTimer = 0;
    out.push({ type: 'circle.ended', id: st.id });
  }
}

/** Quota della fune dalla parte di `st` (0..1; 0,5 = pari). 0,5 anche fuori da uno scontro. */
export function clashShare(st: DomainState): number {
  const c = st.clash;
  if (!c) return 0.5;
  const t = st === c.a ? c.tug : -c.tug;
  return (t + 1) / 2;
}

// ───────── passo ─────────

/**
 * Un passo per tutti i santuari: tempi, fune degli scontri, fine del santuario, fine dell'esaurimento,
 * nuovi scontri tra zone sovrapposte (nell'ordine della lista: deterministico).
 * `clashes` è la lista degli scontri in corso, posseduta da chi chiama.
 */
export function stepDomains(states: readonly DomainState[], clashes: DomainClash[], dt: number, out: DomainSink): void {
  for (const st of states) {
    if (st.sureHitWait > 0) st.sureHitWait = Math.max(0, st.sureHitWait - dt);
    if (st.circleCooldown > 0) st.circleCooldown = Math.max(0, st.circleCooldown - dt);
    if (st.circleTimer > 0) {
      st.circleTimer -= dt;
      if (st.circleTimer <= 1e-6) {
        st.circleTimer = 0;
        out.push({ type: 'circle.ended', id: st.id });
      }
    }
  }
  // scontri: la Risonanza residua tira la fune; verdetto a ±1, allo scadere, o quando un santuario finisce
  for (let i = clashes.length - 1; i >= 0; i--) {
    const c = clashes[i]!;
    c.elapsed += dt;
    push(c, c.a, dt * DOMAIN_CLASH_RES_DRIFT * (c.a.resonance - c.b.resonance));
    const ending = c.a.timer - dt <= 1e-6 || c.b.timer - dt <= 1e-6;
    if (Math.abs(c.tug) >= 1 || c.elapsed >= DOMAIN_CLASH_MAX_S - 1e-6 || ending) resolveClash(c, clashes, out);
  }
  for (const st of states) {
    if (st.phase === 'active') {
      st.timer -= dt;
      st.resonance = Math.max(0, st.timer / st.phaseLength);
      if (st.timer <= 1e-6) endDomain(st, 'expired', out);
    } else if (st.phase === 'burnout') {
      st.timer -= dt;
      if (st.timer <= 1e-6) {
        st.phase = 'idle';
        st.timer = st.phaseLength = 0;
        out.push({ type: 'domain.recovered', id: st.id });
      }
    }
  }
  // nuovi scontri
  for (let i = 0; i < states.length; i++) {
    const a = states[i]!;
    if (a.phase !== 'active' || a.clash) continue;
    for (let j = i + 1; j < states.length; j++) {
      const b = states[j]!;
      if (b.phase !== 'active' || b.clash || !domainsOverlap(a, b)) continue;
      const c: DomainClash = { a, b, tug: 0, elapsed: 0, hitsA: 0, hitsB: 0 };
      a.clash = b.clash = c;
      clashes.push(c);
      out.push({ type: 'clash.started', a: a.id, b: b.id });
      break;
    }
  }
}
