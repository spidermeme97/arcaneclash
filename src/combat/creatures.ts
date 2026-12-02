// Cervello delle creature della sandbox: decide dove andare e quanto in fretta. Puro e deterministico
// (niente three, niente orologio: il caso viene da un Rng con seme). Il movimento vero, la grafica e
// i colpi li gestisce src/gameplay/creatures.
import type { Rng } from '../kernel/rng';
import {
  CREATURE_ANGER_DECAY,
  CREATURE_CHARGE_AIM_S,
  CREATURE_CHARGE_S,
  CREATURE_FALL_DAMAGE,
  CREATURE_FALL_SAFE,
  CREATURE_FIELD_DAMAGE,
  CREATURE_FLEE_S,
  CREATURE_RECOVER_S,
} from './rules';

/** herd = branco (pascola, scappa, se esageri carica); skittish = timido (scappa appena ti avvicini); giant = gigante (cammina e basta) */
export type CreatureBehavior = 'herd' | 'skittish' | 'giant';

export interface CreatureBrainParams {
  behavior: CreatureBehavior;
  walkSpeed: number;
  runSpeed: number;
  /** velocità di carica (solo branco) */
  chargeSpeed: number;
  /** il timido scappa se il giocatore è più vicino di così */
  alertRadius: number;
  /** colpi ravvicinati che fanno caricare invece di scappare (0 = non carica mai) */
  angerToCharge: number;
  /** quanto lontano da casa vaga */
  wanderRadius: number;
}

export type CreatureState = 'idle' | 'wander' | 'flee' | 'charge' | 'recover' | 'dead';

export interface CreatureMind {
  state: CreatureState;
  /** tempo rimasto nello stato (s) */
  timer: number;
  /** tempo passato nello stato (s) */
  elapsed: number;
  /** punto verso cui va (vagare) o direzione di fuga/carica (unitaria) */
  tx: number;
  tz: number;
  anger: number;
}

export interface BrainInput {
  x: number;
  z: number;
  homeX: number;
  homeZ: number;
  playerX: number;
  playerZ: number;
  /** il giocatore è in gioco */
  player: boolean;
  /** colpito in questo passo (in sandbox lo colpisce il giocatore) */
  hurt: boolean;
  /** un compagno di branco vicino è stato colpito */
  alarmed: boolean;
  dt: number;
}

export interface BrainOutput {
  /** velocità desiderata (m/s) sul piano */
  vx: number;
  vz: number;
  /** sta caricando: un contatto col giocatore lo spinge via */
  charging: boolean;
}

export function createMind(): CreatureMind {
  return { state: 'idle', timer: 1, elapsed: 0, tx: 0, tz: 0, anger: 0 };
}

function enter(m: CreatureMind, s: CreatureState, timer: number): void {
  m.state = s;
  m.timer = timer;
  m.elapsed = 0;
}

/** Direzione unitaria (in m.tx/tz) per scappare dal giocatore, piegando verso casa se è lontano. */
function awayFromPlayer(m: CreatureMind, i: BrainInput, rng: Rng): void {
  let dx = i.x - i.playerX;
  let dz = i.z - i.playerZ;
  const l0 = Math.hypot(dx, dz);
  if (l0 > 1e-3) {
    dx /= l0;
    dz /= l0;
  }
  const hx = i.homeX - i.x;
  const hz = i.homeZ - i.z;
  const hl = Math.hypot(hx, hz);
  if (hl > 1e-3) {
    const k = Math.min(1, hl / 40);
    dx += (hx / hl) * k;
    dz += (hz / hl) * k;
  }
  const l = Math.hypot(dx, dz);
  if (l < 1e-3) {
    const a = rng.range(0, Math.PI * 2);
    m.tx = Math.cos(a);
    m.tz = Math.sin(a);
    return;
  }
  m.tx = dx / l;
  m.tz = dz / l;
}

function towardPlayer(m: CreatureMind, i: BrainInput): void {
  const dx = i.playerX - i.x;
  const dz = i.playerZ - i.z;
  const l = Math.hypot(dx, dz) || 1;
  m.tx = dx / l;
  m.tz = dz / l;
}

function pickWander(m: CreatureMind, p: CreatureBrainParams, i: BrainInput, rng: Rng): void {
  const a = rng.range(0, Math.PI * 2);
  const r = Math.sqrt(rng.next()) * p.wanderRadius;
  m.tx = i.homeX + Math.cos(a) * r;
  m.tz = i.homeZ + Math.sin(a) * r;
}

/**
 * Un passo di pensiero. Aggiorna `m` e scrive la velocità desiderata in `out` (niente allocazioni).
 * L'animale morto non pensa: lo stato 'dead' lo imposta (e lo toglie) chi lo gestisce con setDead.
 */
export function thinkCreature(m: CreatureMind, p: CreatureBrainParams, i: BrainInput, rng: Rng, out: BrainOutput): void {
  out.vx = 0;
  out.vz = 0;
  out.charging = false;
  if (m.state === 'dead') return;
  m.anger = Math.max(0, m.anger - CREATURE_ANGER_DECAY * i.dt);
  m.timer -= i.dt;
  m.elapsed += i.dt;

  const distP = i.player ? Math.hypot(i.x - i.playerX, i.z - i.playerZ) : Infinity;

  // reazioni (il gigante non ha paura di niente)
  if (p.behavior !== 'giant') {
    if (i.hurt) {
      m.anger += 1;
      const canCharge = p.behavior === 'herd' && p.angerToCharge > 0 && i.player;
      if (canCharge && m.anger >= p.angerToCharge && m.state !== 'charge' && m.state !== 'recover') {
        towardPlayer(m, i);
        enter(m, 'charge', CREATURE_CHARGE_S);
        m.anger = 0;
      } else if (m.state !== 'charge') {
        awayFromPlayer(m, i, rng);
        enter(m, 'flee', CREATURE_FLEE_S * (p.behavior === 'skittish' ? 1.3 : 1));
      }
    } else if (i.alarmed && (m.state === 'idle' || m.state === 'wander')) {
      awayFromPlayer(m, i, rng);
      enter(m, 'flee', CREATURE_FLEE_S * 0.8);
    } else if (p.behavior === 'skittish' && distP < p.alertRadius && m.state !== 'flee') {
      awayFromPlayer(m, i, rng);
      enter(m, 'flee', CREATURE_FLEE_S * 0.7);
    }
  }

  switch (m.state) {
    case 'idle':
      if (m.timer <= 0) {
        pickWander(m, p, i, rng);
        enter(m, 'wander', rng.range(4, 9));
      }
      return;
    case 'wander': {
      const dx = m.tx - i.x;
      const dz = m.tz - i.z;
      const l = Math.hypot(dx, dz);
      if (l < 0.8 || m.timer <= 0) {
        enter(m, 'idle', rng.range(1.5, p.behavior === 'giant' ? 3 : 5));
        return;
      }
      out.vx = (dx / l) * p.walkSpeed;
      out.vz = (dz / l) * p.walkSpeed;
      return;
    }
    case 'flee':
      if (m.timer <= 0) {
        enter(m, 'idle', rng.range(1, 2.5));
        return;
      }
      // il timido continua a scappare finché il giocatore è vicino
      if (p.behavior === 'skittish' && distP < p.alertRadius && m.timer < 0.5) {
        awayFromPlayer(m, i, rng);
        m.timer = 0.5;
      }
      out.vx = m.tx * p.runSpeed;
      out.vz = m.tz * p.runSpeed;
      return;
    case 'charge':
      if (m.timer <= 0) {
        enter(m, 'recover', CREATURE_RECOVER_S);
        return;
      }
      // all'inizio la carica corregge la mira, poi tira dritto: si può schivare
      if (m.elapsed < CREATURE_CHARGE_AIM_S && i.player) towardPlayer(m, i);
      out.vx = m.tx * p.chargeSpeed;
      out.vz = m.tz * p.chargeSpeed;
      out.charging = true;
      return;
    case 'recover':
      if (m.timer <= 0) enter(m, 'idle', rng.range(0.5, 1.5));
      return;
  }
}

/** La carica è arrivata addosso al giocatore: si ferma a riprendere fiato. */
export function chargeLanded(m: CreatureMind): void {
  if (m.state === 'charge') enter(m, 'recover', CREATURE_RECOVER_S);
}

/** Danno di chi è stato spinto da campi di forza per un totale di `pushed` m/s (vedi CREATURE_FIELD_DAMAGE). */
export function fieldDamage(pushed: number): number {
  return Math.round(Math.max(0, pushed) * CREATURE_FIELD_DAMAGE);
}

/** Danno di una creatura che atterra con velocità verticale `vy` (negativa = cade). 0 se atterra piano. */
export function fallDamage(vy: number): number {
  const speed = -vy;
  return speed > CREATURE_FALL_SAFE ? Math.round((speed - CREATURE_FALL_SAFE) * CREATURE_FALL_DAMAGE) : 0;
}

export function setDead(m: CreatureMind, dead: boolean): void {
  if (dead) {
    enter(m, 'dead', 0);
    return;
  }
  enter(m, 'idle', 1);
  m.anger = 0;
}
