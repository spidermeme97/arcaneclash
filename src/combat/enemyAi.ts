// Cervello dei maghi nemici della sandbox: decide dove andare, quando caricare e lanciare, quando schivare,
// alzare lo scudo o ritirarsi. Puro e deterministico: niente three, niente orologio, il caso viene da un Rng
// con seme. La difficoltà è nei PARAMETRI (profili in content/enemies/*.ts), non in trucchi:
//  · il nemico percepisce solo ciò che vede anche il giocatore (posizione, lanci visibili);
//  · non risponde a un lancio prima del suo tempo di reazione (budget di reazione, testato);
//  · mira con un errore gaussiano seminato, più o meno largo secondo il livello.
// Il movimento vero, la grafica e i lanci (spells.castRemote) li fa src/gameplay/enemies.
import type { Rng } from '../kernel/rng';
import {
  ENEMY_CAST_RANGE,
  ENEMY_DOMAIN_RANGE,
  ENEMY_DOMAIN_THINK_S,
  ENEMY_MELEE_COOLDOWN_S,
  ENEMY_MELEE_RANGE,
  ENEMY_COUNTER_S,
  ENEMY_DODGE_S,
  ENEMY_DODGE_SPEED,
  ENEMY_PARRY_HOLD_S,
  ENEMY_PARRY_LEAD_S,
  ENEMY_PATROL_RADIUS,
  ENEMY_REACT_LATE_S,
  ENEMY_RETREAT_COOLDOWN_S,
  ENEMY_RETREAT_S,
  ENEMY_RETREAT_SPEED,
  ENEMY_RETRY_S,
  ENEMY_SHIELD_COOLDOWN_S,
  ENEMY_SHIELD_HOLD_S,
  ENEMY_SIGHT,
  ENEMY_SPAWN_CLEARANCE,
  ENEMY_SPAWN_SPACING,
  ENEMY_STRAFE_SWITCH_MAX,
  ENEMY_STRAFE_SWITCH_MIN,
  ENEMY_WINDUP_MOVE,
} from './rules';

/** Un incantesimo del repertorio del nemico: quanto spesso lo sceglie e con che carica. */
export interface EnemySpellChoice {
  id: string;
  weight: number;
  /** carica del lancio (0..1), estratta in questo intervallo */
  charge: readonly [number, number];
}

/** Numeri che fanno la difficoltà (vengono dal profilo). */
export interface EnemyBrainParams {
  /** velocità di passo (m/s) */
  moveSpeed: number;
  /** tempo di reazione a un lancio del giocatore (s, min–max) */
  reactionS: readonly [number, number];
  /** errore di mira: deviazione standard dell'angolo (gradi) */
  aimErrorDeg: number;
  /** anticipo del bersaglio in movimento (0 = mira dov'è, 1 = dove sarà) */
  lead: number;
  /** pausa tra due lanci (s, min–max) */
  castIntervalS: readonly [number, number];
  /** durata della carica visibile prima del lancio (s) */
  windupS: number;
  /** probabilità di schivare un lancio visto */
  dodgeChance: number;
  /** probabilità di alzare lo scudo contro un lancio visto (0 = mai) */
  shieldChance: number;
  /** true = scudo a tempo (parata poco prima dell'impatto, poi contrattacco); false = scudo alzato subito */
  parry: boolean;
  /** distanza preferita dal giocatore (m, min–max) */
  preferredRange: readonly [number, number];
  /** quanto gira attorno al giocatore (frazione della velocità; 0 = fermo o dritto) */
  strafe: number;
  /** sotto questa frazione di vita si ritira (0 = mai) */
  retreatBelow: number;
  spells: readonly EnemySpellChoice[];
  /** sequenza di due lanci (es. gelo poi fulmine): dopo `first` lancia subito `then` */
  combo: { first: string; then: string; gapS: number } | null;
}

export type EnemyState = 'patrol' | 'approach' | 'strafe' | 'windup' | 'dodge' | 'retreat' | 'dead';

export interface EnemyMind {
  state: EnemyState;
  /** tempo rimasto nello stato (s) */
  timer: number;
  /** tempo passato nello stato (s) */
  elapsed: number;
  /** pattuglia: punto verso cui va; schivata e ritirata: direzione unitaria */
  tx: number;
  tz: number;
  /** lato su cui gira attorno al giocatore (+1/-1) e quando cambiarlo */
  strafeDir: number;
  strafeT: number;
  /** tempo al prossimo lancio (s) */
  nextCast: number;
  /** incantesimo in carica e sua carica */
  spell: string | null;
  charge: number;
  /** durata della carica in corso (s) */
  windupLen: number;
  /** secondo colpo della combo in attesa */
  comboNext: string | null;
  /** reazione in arrivo: tempo che manca (s, <0 = nessuna) e tempo all'impatto previsto del lancio visto */
  reactIn: number;
  threatEta: number;
  /** scudo: attesa prima di alzarlo, tempo per cui resta su, ricarica */
  shieldDelay: number;
  shieldT: number;
  shieldCd: number;
  /** dopo la parata contrattacca */
  counter: boolean;
  retreatCd: number;
  /** contatori (test e statistiche): reazioni avviate, scudi, schivate, lanci */
  reactions: number;
  shields: number;
  dodges: number;
  casts: number;
}

export interface EnemyInput {
  x: number;
  z: number;
  /** punto di nascita (centro della pattuglia) */
  homeX: number;
  homeZ: number;
  /** il giocatore è in gioco e vivo */
  player: boolean;
  playerX: number;
  playerZ: number;
  /** frazione di vita del nemico (0..1) */
  hpFrac: number;
  /** il giocatore ha appena lanciato qualcosa verso questo nemico (visibile) */
  threat: boolean;
  /** secondi all'impatto previsto di quel lancio (0 = istantaneo) */
  threatEta: number;
  /** può lanciare (non stordito né silenziato) */
  canCast: boolean;
  /** può muoversi (non congelato né stordito) */
  canMove: boolean;
  /** linea di tiro libera verso il giocatore */
  los: boolean;
  /** può iniziare una carica adesso (limite di nemici che caricano insieme) */
  mayAttack: boolean;
  dt: number;
}

export interface EnemyOutput {
  /** velocità desiderata sul piano (m/s) */
  vx: number;
  vz: number;
  /** carica visibile 0..1 (bagliore, braccia alzate) e incantesimo che sta caricando */
  windup: number;
  spell: string | null;
  /** lancio da fare in questo passo (null = nessuno) */
  cast: string | null;
  charge: number;
  /** errore di mira del lancio (radianti) in orizzontale e in verticale, e anticipo (0..1) */
  aimYaw: number;
  aimPitch: number;
  lead: number;
  /** scudo alzato verso il giocatore */
  shield: boolean;
}

export function createEnemyMind(): EnemyMind {
  return {
    state: 'patrol', timer: 0, elapsed: 0, tx: 0, tz: 0, strafeDir: 1, strafeT: 0,
    nextCast: 1.5, spell: null, charge: 0, windupLen: 0, comboNext: null,
    reactIn: -1, threatEta: 0, shieldDelay: 0, shieldT: 0, shieldCd: 0, counter: false, retreatCd: 0,
    reactions: 0, shields: 0, dodges: 0, casts: 0,
  };
}

export function createEnemyOutput(): EnemyOutput {
  return { vx: 0, vz: 0, windup: 0, spell: null, cast: null, charge: 0, aimYaw: 0, aimPitch: 0, lead: 0, shield: false };
}

function enter(m: EnemyMind, s: EnemyState, timer: number): void {
  m.state = s;
  m.timer = timer;
  m.elapsed = 0;
}

/** Numero gaussiano (media 0, deviazione 1) dal generatore seminato (Box–Muller). */
export function gaussian(rng: Rng): number {
  const u1 = 1 - rng.next();
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Errore di mira (radianti) per una deviazione standard in gradi. */
export function aimError(rng: Rng, sdDeg: number): number {
  return gaussian(rng) * ((sdDeg * Math.PI) / 180);
}

/** Sceglie un incantesimo del repertorio secondo i pesi. */
function pickSpell(p: EnemyBrainParams, rng: Rng): EnemySpellChoice | null {
  let total = 0;
  for (const s of p.spells) total += Math.max(0, s.weight);
  if (total <= 0) return null;
  let r = rng.next() * total;
  for (const s of p.spells) {
    r -= Math.max(0, s.weight);
    if (r < 0) return s;
  }
  return p.spells[p.spells.length - 1] ?? null;
}

function chargeOf(p: EnemyBrainParams, id: string, rng: Rng): number {
  for (const s of p.spells) if (s.id === id) return rng.range(s.charge[0], s.charge[1]);
  return 0.5;
}

/** Cancella la carica in corso (schivata, scudo, stordimento): il prossimo lancio arriva poco dopo. */
function cancelWindup(m: EnemyMind, retry: number): void {
  if (m.state !== 'windup') return;
  m.spell = null;
  m.nextCast = Math.max(m.nextCast, retry);
  enter(m, 'strafe', 0);
}

/** La reazione a un lancio visto, quando il tempo di reazione è passato. */
function react(m: EnemyMind, p: EnemyBrainParams, i: EnemyInput, rng: Rng): void {
  // troppo tardi: il colpo è già arrivato (succede spesso al livello facile)
  if (m.threatEta < -ENEMY_REACT_LATE_S) return;
  if (m.state === 'dead' || m.state === 'retreat') return;
  // scudo: l'intermedio non lo alza mentre carica, il difficile interrompe la carica per parare
  const canShield = p.shieldChance > 0 && m.shieldCd <= 0 && (m.state !== 'windup' || p.parry);
  if (canShield && rng.chance(p.shieldChance)) {
    cancelWindup(m, ENEMY_COUNTER_S);
    m.shields++;
    m.shieldCd = ENEMY_SHIELD_COOLDOWN_S;
    if (p.parry) {
      m.shieldDelay = Math.max(0, m.threatEta - ENEMY_PARRY_LEAD_S);
      m.shieldT = m.shieldDelay + ENEMY_PARRY_HOLD_S;
      m.counter = true;
    } else {
      m.shieldDelay = 0;
      m.shieldT = ENEMY_SHIELD_HOLD_S;
    }
    return;
  }
  if (i.canMove && rng.chance(p.dodgeChance)) {
    cancelWindup(m, ENEMY_RETRY_S * 0.5);
    m.dodges++;
    // scarto perpendicolare alla linea di tiro; chi gira attorno cambia lato (più difficile da seguire)
    let dx = i.playerX - i.x;
    let dz = i.playerZ - i.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const side = p.strafe > 0 ? -m.strafeDir : rng.chance(0.5) ? 1 : -1;
    m.strafeDir = side;
    m.tx = -dz * side;
    m.tz = dx * side;
    enter(m, 'dodge', ENEMY_DODGE_S);
  }
}

/**
 * Un passo di pensiero. Aggiorna `m` e scrive in `out` (niente allocazioni).
 * Il nemico morto non pensa: lo stato 'dead' lo impostano setEnemyDead/reviveEnemy.
 */
export function thinkEnemy(m: EnemyMind, p: EnemyBrainParams, i: EnemyInput, rng: Rng, out: EnemyOutput): void {
  out.vx = 0;
  out.vz = 0;
  out.windup = 0;
  out.spell = null;
  out.cast = null;
  out.charge = 0;
  out.aimYaw = 0;
  out.aimPitch = 0;
  out.lead = 0;
  out.shield = false;
  if (m.state === 'dead') return;
  const dt = i.dt;
  m.timer -= dt;
  m.elapsed += dt;
  m.shieldCd = Math.max(0, m.shieldCd - dt);
  m.retreatCd = Math.max(0, m.retreatCd - dt);

  const dx = i.playerX - i.x;
  const dz = i.playerZ - i.z;
  const dist = Math.hypot(dx, dz);
  const sees = i.player && dist < ENEMY_SIGHT;
  const ux = dist > 1e-3 ? dx / dist : 0;
  const uz = dist > 1e-3 ? dz / dist : 1;

  // ── scudo ──
  if (m.shieldT > 0) {
    m.shieldT -= dt;
    if (m.shieldDelay > 0) m.shieldDelay -= dt;
    else out.shield = true;
    if (m.shieldT <= 0 && m.counter) {
      // parata finita: contrattacco
      m.counter = false;
      m.nextCast = Math.min(m.nextCast, ENEMY_COUNTER_S);
    }
  }

  // ── reazioni a un lancio visto (mai prima del tempo di reazione) ──
  if (m.reactIn >= 0) {
    m.reactIn -= dt;
    m.threatEta -= dt;
    if (m.reactIn < 0) {
      m.reactIn = -1;
      if (sees) react(m, p, i, rng);
    }
  } else if (i.threat && sees) {
    m.reactions++;
    m.reactIn = rng.range(p.reactionS[0], p.reactionS[1]);
    m.threatEta = i.threatEta;
  }

  // ── controllo: stordito o silenziato perde la carica ──
  if (!i.canCast && m.state === 'windup') cancelWindup(m, ENEMY_RETRY_S);

  // ── giocatore assente o lontano: pattuglia attorno a casa ──
  if (!sees) {
    if (m.state === 'windup' || m.state === 'dodge' || m.state === 'retreat' || m.state === 'approach' || m.state === 'strafe') {
      m.spell = null;
      enter(m, 'patrol', 0);
    }
    if (m.timer <= 0 || Math.hypot(m.tx - i.x, m.tz - i.z) < 0.8) {
      const a = rng.range(0, Math.PI * 2);
      const r = Math.sqrt(rng.next()) * ENEMY_PATROL_RADIUS;
      m.tx = i.homeX + Math.cos(a) * r;
      m.tz = i.homeZ + Math.sin(a) * r;
      m.timer = rng.range(3, 7);
    }
    const px = m.tx - i.x;
    const pz = m.tz - i.z;
    const pl = Math.hypot(px, pz);
    if (pl > 0.8) {
      out.vx = (px / pl) * p.moveSpeed * 0.5;
      out.vz = (pz / pl) * p.moveSpeed * 0.5;
    }
    return;
  }

  // ── ferito: si ritira (una volta ogni tanto) ──
  if (p.retreatBelow > 0 && i.hpFrac < p.retreatBelow && m.retreatCd <= 0 && m.state !== 'retreat' && m.state !== 'dodge') {
    m.spell = null;
    m.retreatCd = ENEMY_RETREAT_COOLDOWN_S;
    enter(m, 'retreat', ENEMY_RETREAT_S);
  }

  switch (m.state) {
    case 'dodge':
      if (m.timer <= 0) {
        enter(m, 'strafe', 0);
        break;
      }
      out.vx = m.tx * ENEMY_DODGE_SPEED;
      out.vz = m.tz * ENEMY_DODGE_SPEED;
      return;
    case 'retreat':
      if (m.timer <= 0) {
        m.nextCast = Math.min(m.nextCast, 0.4);
        enter(m, 'strafe', 0);
        break;
      }
      out.vx = -ux * p.moveSpeed * ENEMY_RETREAT_SPEED;
      out.vz = -uz * p.moveSpeed * ENEMY_RETREAT_SPEED;
      return;
    case 'windup': {
      const k = m.windupLen > 0 ? Math.min(1, m.elapsed / m.windupLen) : 1;
      out.windup = k;
      out.spell = m.spell;
      // mentre carica si sposta piano di lato
      move(m, p, i, rng, dist, ux, uz, out, ENEMY_WINDUP_MOVE);
      if (m.elapsed >= m.windupLen && m.spell) {
        out.cast = m.spell;
        out.charge = m.charge;
        out.aimYaw = aimError(rng, p.aimErrorDeg);
        out.aimPitch = aimError(rng, p.aimErrorDeg) * 0.5;
        out.lead = p.lead;
        m.casts++;
        const combo = p.combo;
        if (combo && m.spell === combo.first && !m.comboNext) {
          m.comboNext = combo.then;
          m.nextCast = combo.gapS;
        } else {
          m.nextCast = rng.range(p.castIntervalS[0], p.castIntervalS[1]);
        }
        m.spell = null;
        enter(m, 'strafe', 0);
      }
      return;
    }
    default:
      break;
  }

  // ── avvicinarsi, girare attorno, caricare ──
  move(m, p, i, rng, dist, ux, uz, out, 1);
  m.nextCast -= dt;
  const shielding = m.shieldT > 0;
  if (m.nextCast <= 0 && i.canCast && i.los && i.mayAttack && !shielding && dist <= ENEMY_CAST_RANGE) {
    let id: string | null = m.comboNext;
    let windup = p.windupS;
    if (id) {
      // secondo colpo della combo: carica corta, è già "in canna"
      m.comboNext = null;
      windup *= 0.5;
    } else {
      id = pickSpell(p, rng)?.id ?? null;
    }
    if (id) {
      m.spell = id;
      m.charge = chargeOf(p, id, rng);
      m.windupLen = windup;
      enter(m, 'windup', windup);
      out.windup = 0;
      out.spell = id;
    }
  } else if (m.nextCast <= 0 && m.comboNext && !i.los) {
    // la combo non ha più senso se il bersaglio è sparito
    m.comboNext = null;
  }
}

/** Avvicinarsi alla distanza preferita e girare attorno al giocatore. */
function move(m: EnemyMind, p: EnemyBrainParams, i: EnemyInput, rng: Rng, dist: number, ux: number, uz: number, out: EnemyOutput, scale: number): void {
  const [near, far] = p.preferredRange;
  m.strafeT -= i.dt;
  if (m.strafeT <= 0) {
    m.strafeT = rng.range(ENEMY_STRAFE_SWITCH_MIN, ENEMY_STRAFE_SWITCH_MAX);
    m.strafeDir = -m.strafeDir;
  }
  let radial = 0;
  // senza linea di tiro si avvicina per trovarla
  if (dist > far || !i.los) radial = 1;
  else if (dist < near) radial = -0.8;
  else radial = ((dist - (near + far) / 2) / Math.max(1, far - near)) * 0.6;
  if (m.state !== 'windup') {
    if (dist > far || !i.los) m.state = 'approach';
    else if (m.state === 'approach' || m.state === 'patrol') enter(m, 'strafe', 0);
  }
  const lateral = p.strafe * m.strafeDir;
  let vx = ux * radial - uz * lateral;
  let vz = uz * radial + ux * lateral;
  const l = Math.hypot(vx, vz);
  if (l > 1) {
    vx /= l;
    vz /= l;
  }
  out.vx = vx * p.moveSpeed * scale;
  out.vz = vz * p.moveSpeed * scale;
}

export function setEnemyDead(m: EnemyMind): void {
  m.spell = null;
  m.comboNext = null;
  m.reactIn = -1;
  m.shieldT = 0;
  m.shieldDelay = 0;
  m.counter = false;
  enter(m, 'dead', 0);
}

/** Di nuovo in gioco (nuovo nemico al posto di quello abbattuto): primo lancio dopo `firstCast` s. */
export function reviveEnemy(m: EnemyMind, firstCast: number): void {
  setEnemyDead(m);
  m.retreatCd = 0;
  m.shieldCd = 0;
  m.nextCast = firstCast;
  enter(m, 'patrol', 0);
}

// ───────── nascita dei nemici ─────────

export interface SpawnZone {
  x: number;
  z: number;
  radius: number;
}

export interface SpawnQuery {
  /** giocatore */
  px: number;
  pz: number;
  /** distanza dal giocatore (m) */
  minDist: number;
  maxDist: number;
  /** distanza massima dal centro del mondo (m) */
  limit: number;
  /** impronte delle strutture da evitare */
  obstacles: readonly SpawnZone[];
  /** altri nemici già in campo */
  others: ReadonlyArray<{ x: number; z: number }>;
}

/**
 * Punto di nascita di un nemico: lontano dal giocatore, dentro il mondo (raggiungibile a piedi), fuori dalle
 * strutture e lontano dagli altri nemici. Prova punti a caso (seminati) e tiene il primo valido, altrimenti
 * quello con più spazio libero. Scrive in `out`; ritorna false se ha dovuto ripiegare sul migliore.
 */
export function pickSpawn(q: SpawnQuery, rng: Rng, out: { x: number; z: number }): boolean {
  let bestScore = -Infinity;
  for (let k = 0; k < 48; k++) {
    const a = rng.range(0, Math.PI * 2);
    const d = rng.range(q.minDist, q.maxDist);
    let x = q.px + Math.cos(a) * d;
    let z = q.pz + Math.sin(a) * d;
    const r = Math.hypot(x, z);
    if (r > q.limit) {
      x *= q.limit / r;
      z *= q.limit / r;
    }
    // spazio libero: distanza dal bordo della struttura più vicina e dagli altri nemici
    let clear = Infinity;
    for (const o of q.obstacles) clear = Math.min(clear, Math.hypot(x - o.x, z - o.z) - o.radius - ENEMY_SPAWN_CLEARANCE);
    let spaced = Infinity;
    for (const o of q.others) spaced = Math.min(spaced, Math.hypot(x - o.x, z - o.z) - ENEMY_SPAWN_SPACING);
    const fromPlayer = Math.hypot(x - q.px, z - q.pz) - q.minDist * 0.8;
    const ok = clear >= 0 && spaced >= 0 && fromPlayer >= 0;
    const score = Math.min(clear, spaced, fromPlayer);
    if (ok) {
      out.x = x;
      out.z = z;
      return true;
    }
    if (score > bestScore) {
      bestScore = score;
      out.x = x;
      out.z = z;
    }
  }
  return false;
}

// ───────── tattiche: Santuario, Cerchio Minimo, corpo a corpo (fase successiva del modulo A) ─────────

export interface EnemyTacticsParams {
  /** apre il Santuario quando ha la Risonanza piena */
  domain: boolean;
  /** probabilità di colpire a pugni quando sei a portata (0 = mai) */
  melee: number;
}

export interface EnemyTacticsInput {
  /** distanza dal giocatore (m, sul piano) */
  dist: number;
  /** Risonanza piena e Santuario disponibile */
  domainReady: boolean;
  /** è dentro un Santuario del giocatore (colpo garantito su di lui) */
  inPlayerDomain: boolean;
  /** Cerchio Minimo disponibile */
  circleReady: boolean;
  /** può agire (non stordito, vivo, il giocatore c'è) */
  canAct: boolean;
  dt: number;
}

export interface EnemyTacticsMind {
  meleeCd: number;
  /** pausa tra due decisioni sul Santuario (non apre al primo frame utile: sembra più umano) */
  domainWait: number;
}

export interface EnemyTacticsOutput {
  domain: boolean;
  circle: boolean;
  melee: boolean;
}

export function createTacticsMind(): EnemyTacticsMind {
  return { meleeCd: 0, domainWait: 0.8 };
}

/** Decide le mosse speciali del nemico per questo passo. Puro: il caso arriva da `rng`. */
export function thinkTactics(p: EnemyTacticsParams, i: EnemyTacticsInput, m: EnemyTacticsMind, rng: Rng, out: EnemyTacticsOutput): void {
  out.domain = false;
  out.circle = false;
  out.melee = false;
  m.meleeCd = Math.max(0, m.meleeCd - i.dt);
  m.domainWait = Math.max(0, m.domainWait - i.dt);
  if (!i.canAct) return;
  if (p.domain && m.domainWait <= 0) {
    if (i.inPlayerDomain) {
      // dentro il tuo Santuario: risponde col suo (scontro) se può, altrimenti si chiude nel Cerchio
      m.domainWait = ENEMY_DOMAIN_THINK_S;
      if (i.domainReady && rng.next() < 0.7) out.domain = true;
      else if (i.circleReady) out.circle = true;
      return;
    }
    if (i.domainReady && i.dist < ENEMY_DOMAIN_RANGE) {
      m.domainWait = ENEMY_DOMAIN_THINK_S;
      if (rng.next() < 0.6) {
        out.domain = true;
        return;
      }
    }
  }
  if (p.melee > 0 && m.meleeCd <= 0 && i.dist < ENEMY_MELEE_RANGE) {
    m.meleeCd = ENEMY_MELEE_COOLDOWN_S;
    if (rng.next() < p.melee) out.melee = true;
  }
}
