// Maghi nemici della sandbox (modulo A). Li fa nascere lontano dal giocatore (fuori dalle strutture, sul
// terreno, dentro il mondo), li muove seguendo il loro cervello puro (src/combat/enemyAi.ts) e li fa lanciare
// incantesimi VERI con spells.castRemote({ casterId: 'enemy:<n>' }), dopo una carica visibile.
// Sono bersagli (S.targets) e combattenti (S.combat): gelo, fuoco, tornado, singolarità e numeri volanti
// funzionano su di loro come sulle creature. Abbattuti spariscono con un lampo e ne arriva un altro dopo un po'.
// La difficoltà è un dato: il profilo scelto in content/enemies/*.ts (impostazione sandboxEnemies).
// Con nemici attivi il giocatore ha la vita (PlayerVitals); senza, la sandbox resta com'era.
import * as THREE from 'three';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { EnemyProfile, Scalar } from '../../sdk';
import { evalScalar } from '../../sdk';
import type { FrameContext } from '../../kernel/loop';
import { Rng } from '../../kernel/rng';
import type { MaterialLibrary } from '../../adapters/render/materials';
import {
  ENEMY_RESPAWN_S,
  ENEMY_SPAWN_MAX,
  ENEMY_SPAWN_MIN,
  ENEMY_THREAT_CONE_DEG,
  ENEMY_THREAT_SPEED,
  CREATURE_FIELD_TICK_S,
  createEnemyMind,
  createTacticsMind,
  thinkTactics,
  DOMAIN_RADIUS,
  ENEMY_MELEE_DAMAGE,
  type EnemyTacticsInput,
  type EnemyTacticsMind,
  type EnemyTacticsOutput,
  createEnemyOutput,
  fallDamage,
  farthestPoint,
  fieldDamage,
  pickSpawn,
  reviveEnemy,
  setEnemyDead,
  thinkEnemy,
  type EnemyInput,
  type EnemyMind,
} from '../../combat';
import type { Hit } from '../targets';
import type { MarkHandle } from '../../systems/vfx/vfx';
import { coneBlocks, DEFAULT_SHIELD } from '../shield';
import { PlayerVitals } from '../playerVitals';
import { t } from '../../systems/ui/i18n';
import { enemyLevelLabel } from '../../systems/ui/enemyChoice';
import { buildEnemyRig, setEnemyBar, type EnemyRig } from './enemyRig';

const GRAVITY = 20;
/** quanto in fretta la velocità raggiunge quella voluta (1/s) */
const ACCEL = 7;
const KICK_DRAG = 3;
/** i campi di forza spostano il mago nemico come il giocatore (un po' di più: niente controller fisico) */
const PUSH_GAIN = 1.4;
const LIFT_GAIN = 1.5;
/** quanto lontano dal centro può andare (frazione della dimensione del mondo) */
const WORLD_LIMIT = 0.4;
const RADIUS = 0.45;
const HALF_HEIGHT = 0.9;
/** distanza minima tra due nemici e dal giocatore (m) */
const SEPARATION = 1.3;
/** ogni quanto (s) si controlla la linea di tiro verso il giocatore */
const LOS_EVERY = 0.25;
/** altezza degli occhi e della mano che lancia (m) */
const EYE_Y = 1.6;
/** tempo prima del primo lancio di un nemico appena arrivato (s) */
const FIRST_CAST_S = 2.5;
/** caduta e sparizione dopo essere stato abbattuto (s) */
const FALL_S = 0.6;
const VANISH_S = 1.1;

interface Enemy {
  n: number;
  id: string;
  mind: EnemyMind;
  tactics: EnemyTacticsMind;
  rng: Rng;
  rig: EnemyRig;
  home: { x: number; z: number };
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  kick: THREE.Vector3;
  air: number;
  vy: number;
  /** direzione del corpo (rotazione attorno a Y, 0 = guarda +Z) */
  yaw: number;
  /** direzione verso il giocatore (unitaria), per lo scudo */
  facing: THREE.Vector3;
  dead: boolean;
  deadT: number;
  vanished: boolean;
  pushed: number;
  pushT: number;
  losT: number;
  los: boolean;
  threat: boolean;
  threatEta: number;
  windup: number;
  spell: string | null;
  shield: boolean;
  speed: number;
  animT: number;
  /** telegrafo a terra della carica (preso dal pool dei VFX alla prima carica) */
  mark: MarkHandle | null;
  untarget: (() => void) | null;
}

const playerC = new THREE.Vector3();
const prevPlayerC = new THREE.Vector3();
const playerVel = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const spawnOut = { x: 0, z: 0 };
const UP = new THREE.Vector3(0, 1, 0);

export class EnemySystem {
  readonly vitals: PlayerVitals;
  private list: Enemy[] = [];
  private profile: EnemyProfile | null = null;
  /** livello in uso ('none' o id del profilo) */
  private level = 'none';
  private inSandbox = false;
  private castSeq = 0;
  private spawnSeq = 0;
  private readonly input: EnemyInput = {
    x: 0, z: 0, homeX: 0, homeZ: 0, player: false, playerX: 0, playerZ: 0, hpFrac: 1,
    threat: false, threatEta: 0, canCast: true, canMove: true, los: false, mayAttack: true, dt: 0,
  };
  private readonly out = createEnemyOutput();
  private meleeSeq = 0;
  private readonly tIn: EnemyTacticsInput = { dist: 0, domainReady: false, inPlayerDomain: false, circleReady: false, canAct: false, dt: 0 };
  private readonly tOut: EnemyTacticsOutput = { domain: false, circle: false, melee: false };
  private hasPrevPlayer = false;
  /** punti di vista e posizioni dei nemici vivi (riusati per la rinascita del giocatore) */
  private readonly anchorPts: Array<{ x: number; z: number }> = [];
  private readonly enemyPts: Array<{ x: number; z: number }> = [];

  constructor(private game: GameContext, private materials: MaterialLibrary) {
    this.vitals = new PlayerVitals(game, () => this.respawnIndex());
    game.events.on('combat', (e) => {
      if (e.type !== 'death') return;
      const en = this.list.find((x) => x.id === e.targetId);
      if (en && !en.dead) this.kill(en);
    });
    // i lanci del giocatore sono visibili: il nemico verso cui mira può reagire (dopo il suo tempo di reazione)
    game.events.on('spell.cast', (e) => {
      if (this.list.length === 0) return;
      if (e.casterId !== game.services.get(S.spells).casterId) return;
      this.onPlayerCast(e.spellId, e.point ?? null);
    });
    // potenza dei lanci dei nemici secondo il livello
    game.services.get(S.spells).addPowerModifier((c) => (this.profile && c.casterId.startsWith('enemy:') ? this.profile.power : 1));
    // il colpo garantito di un nemico non colpisce gli altri nemici (sono una squadra)
    const domains = game.services.tryGet(S.domains);
    if (domains) {
      const base = domains.hostile;
      domains.hostile = (a, b) => base(a, b) && !(a.startsWith('enemy:') && b.startsWith('enemy:'));
    }
    // la scelta dei nemici dalla pausa vale subito
    game.settings.subscribe((v) => {
      if (this.inSandbox && v.sandboxEnemies !== this.level) this.apply(v.sandboxEnemies, true);
    });
  }

  get count(): number {
    return this.list.length;
  }

  get active(): boolean {
    return this.profile !== null;
  }

  // ───────── sandbox ─────────
  /** La sandbox è partita (giocatore già in campo): nemici secondo le impostazioni. */
  enterSandbox(): void {
    this.inSandbox = true;
    this.level = 'none';
    this.apply(this.game.settings.get().sandboxEnemies, false);
  }

  exitSandbox(): void {
    this.inSandbox = false;
    this.stop();
    this.level = 'none';
  }

  /** Tasto R: nemici nuovi lontano, vita piena. */
  resetAll(): void {
    if (!this.profile) return;
    this.vitals.reset();
    for (const e of this.list) this.respawn(e);
  }

  private apply(level: string, announce: boolean): void {
    const profile = level === 'none' ? undefined : this.game.content.enemies.get(level);
    this.level = level;
    if (!profile) {
      const had = this.active;
      this.stop();
      if (announce && had) this.game.events.emit('toast', { text: t('enemies.off') });
      return;
    }
    this.start(profile);
    this.game.events.emit('toast', { text: t('enemies.arrive', { level: enemyLevelLabel(level) }) });
  }

  private start(profile: EnemyProfile): void {
    this.clearEnemies();
    this.profile = profile;
    const s = this.game.services;
    s.get(S.player).center(playerC);
    this.hasPrevPlayer = false;
    for (let i = 0; i < profile.count; i++) this.spawn(i);
    this.vitals.start();
  }

  private stop(): void {
    this.clearEnemies();
    this.profile = null;
    this.vitals.stop();
  }

  private clearEnemies(): void {
    const combat = this.game.services.get(S.combat);
    for (const e of this.list) {
      e.untarget?.();
      combat.remove(e.id);
      e.mark?.release();
      e.rig.dispose();
    }
    this.list.length = 0;
  }

  // ───────── nascita, morte, ricomparsa ─────────
  private spawn(n: number): void {
    const p = this.profile!;
    const s = this.game.services;
    const id = `enemy:${n}`;
    const rng = new Rng(`${s.get(S.world).def?.seed ?? 'world'}:enemy:${p.id}:${n}:${this.spawnSeq++}`);
    const rig = buildEnemyRig(this.materials, s.get(S.render).scene, p.colors.robe, p.colors.trim, p.colors.trim);
    const e: Enemy = {
      n, id, rng, rig, mind: createEnemyMind(), tactics: createTacticsMind(),
      home: { x: 0, z: 0 },
      pos: new THREE.Vector3(), vel: new THREE.Vector3(), kick: new THREE.Vector3(),
      air: 0, vy: 0, yaw: 0, facing: new THREE.Vector3(0, 0, 1),
      dead: false, deadT: 0, vanished: false, pushed: 0, pushT: 0, losT: n * 0.07, los: false,
      threat: false, threatEta: 0, windup: 0, spell: null, shield: false, speed: 0, animT: rng.range(0, 10),
      untarget: null, mark: null,
    };
    this.list.push(e);
    this.place(e);
  }

  /** Mette il nemico in un punto di nascita nuovo, vivo e a vita piena. */
  private place(e: Enemy): void {
    const s = this.game.services;
    const world = s.get(S.world);
    const size = world.def?.size ?? 200;
    s.get(S.player).center(playerC);
    this.enemyPts.length = 0;
    for (const o of this.list) if (o !== e && !o.dead) this.enemyPts.push(o.pos);
    pickSpawn(
      { px: playerC.x, pz: playerC.z, minDist: ENEMY_SPAWN_MIN, maxDist: ENEMY_SPAWN_MAX, limit: size * WORLD_LIMIT * 0.95, obstacles: world.obstacles, others: this.enemyPts },
      e.rng,
      spawnOut,
    );
    e.home.x = spawnOut.x;
    e.home.z = spawnOut.z;
    e.pos.set(spawnOut.x, world.heightAt(spawnOut.x, spawnOut.z), spawnOut.z);
    e.vel.set(0, 0, 0);
    e.kick.set(0, 0, 0);
    e.air = 0;
    e.vy = 0;
    e.yaw = Math.atan2(playerC.x - e.pos.x, playerC.z - e.pos.z);
    e.dead = false;
    e.vanished = false;
    e.windup = 0;
    e.spell = null;
    e.shield = false;
    e.threat = false;
    e.pushed = 0;
    reviveEnemy(e.mind, FIRST_CAST_S + e.rng.range(0, 1.5));
    const combat = s.get(S.combat);
    combat.ensure(e.id, { maxHp: this.profile!.hp });
    combat.reset(e.id);
    e.rig.root.visible = true;
    e.rig.pivot.rotation.set(0, 0, 0);
    e.rig.root.position.copy(e.pos);
    setEnemyBar(e.rig, 1);
    this.register(e);
    // arriva con un lampo
    tmpA.copy(e.pos).setY(e.pos.y + 1);
    s.get(S.vfx).burst('cast-flash', tmpA, { count: 2, color: this.profile!.colors.trim });
  }

  private register(e: Enemy): void {
    e.untarget?.();
    e.untarget = this.game.services.get(S.targets).add({
      id: e.id,
      authoritative: true,
      radius: RADIUS,
      halfHeight: HALF_HEIGHT,
      center: (out) => out.copy(e.pos).setY(e.pos.y + HALF_HEIGHT),
      warded: () => false,
      shieldBlocks: (v) => e.shield && !e.dead && coneBlocks(e.facing, v, DEFAULT_SHIELD.coneCos),
      onShieldHit: (hit, splash) => this.onShieldHit(e, hit, splash),
      onHit: (hit) => this.onHit(e, hit),
      push: (dv) => {
        if (e.dead) return;
        e.kick.x += dv.x * PUSH_GAIN;
        e.kick.y += dv.y * PUSH_GAIN * LIFT_GAIN;
        e.kick.z += dv.z * PUSH_GAIN;
        e.pushed += dv.length();
      },
      teleport: (c) => {
        if (e.dead) return;
        e.pos.set(c.x, this.game.services.get(S.world).heightAt(c.x, c.z), c.z);
      },
    });
  }

  private onHit(e: Enemy, hit: Hit): void {
    // niente fuoco amico tra nemici
    if (e.dead || hit.casterId.startsWith('enemy:')) return;
    this.game.services.get(S.combat).hit(e.id, hit);
    e.rig.model.flinch(Math.min(1, hit.damage / 25));
    if (hit.knockback.lengthSq() > 0) e.kick.addScaledVector(hit.knockback, 0.6);
  }

  private onShieldHit(e: Enemy, hit: Hit, splash: boolean): void {
    if (e.dead || hit.casterId.startsWith('enemy:')) return;
    e.rig.shield.flashHit(0, 0, !splash);
    const s = this.game.services;
    s.get(S.audio).play('ward', { position: e.pos, volume: 0.7 });
    this.floatText(e, t('enemies.blocked'));
    if (hit.knockback.lengthSq() > 0) e.kick.addScaledVector(hit.knockback, 0.25);
    // dai danni ad area passa una piccola parte, senza stati
    if (splash && hit.damage > 0) s.get(S.combat).hit(e.id, hit, false);
  }

  private kill(e: Enemy): void {
    e.dead = true;
    e.deadT = 0;
    e.windup = 0;
    e.spell = null;
    e.shield = false;
    setEnemyDead(e.mind);
    e.vel.set(0, 0, 0);
    // i colpi ora passano oltre
    e.untarget?.();
    e.untarget = null;
    const s = this.game.services;
    s.get(S.audio).play('debris', { position: e.pos, volume: 0.8 });
    this.game.events.emit('toast', { text: t('enemies.down') });
  }

  private respawn(e: Enemy): void {
    this.place(e);
    this.game.services.get(S.audio).play('magic', { position: e.pos, volume: 0.6 });
  }

  /** Punto di vista più lontano dai nemici vivi (rinascita del giocatore). */
  private respawnIndex(): number {
    const anchors = this.game.services.get(S.world).anchors;
    this.anchorPts.length = 0;
    for (const a of anchors) this.anchorPts.push(a.position);
    this.enemyPts.length = 0;
    for (const e of this.list) if (!e.dead) this.enemyPts.push(e.pos);
    return farthestPoint(this.anchorPts, this.enemyPts);
  }

  // ───────── percezione ─────────
  /** Il giocatore ha lanciato: minaccia per il nemico verso cui mirava (lo vede partire). */
  private onPlayerCast(spellId: string, point: [number, number, number] | null): void {
    const s = this.game.services;
    const player = s.get(S.player);
    if (!player.spawned) return;
    const def = this.game.content.spells.get(spellId);
    const beam = def?.effects[0]?.type === 'beam';
    player.center(tmpA);
    // direzione del lancio: verso il punto mirato, oppure dove guarda la camera
    if (point) tmpB.set(point[0] - tmpA.x, point[1] - tmpA.y, point[2] - tmpA.z);
    else tmpB.set(-Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), -Math.cos(player.yaw) * Math.cos(player.pitch));
    if (tmpB.lengthSq() < 1e-6) return;
    tmpB.normalize();
    const cone = Math.cos((ENEMY_THREAT_CONE_DEG * Math.PI) / 180);
    for (const e of this.list) {
      if (e.dead) continue;
      tmpC.copy(e.pos).setY(e.pos.y + HALF_HEIGHT).sub(tmpA);
      const d = tmpC.length();
      if (d < 1e-3) continue;
      // incantesimi a punto (tornado, singolarità): minaccia se il punto è vicino al nemico
      const nearPoint = point !== null && Math.hypot(point[0] - e.pos.x, point[2] - e.pos.z) < 5;
      if (tmpC.dot(tmpB) / d >= cone || nearPoint) {
        e.threat = true;
        e.threatEta = beam ? 0 : d / ENEMY_THREAT_SPEED;
      }
    }
  }

  private checkLos(e: Enemy): boolean {
    const s = this.game.services;
    const player = s.get(S.player);
    tmpA.copy(e.pos).setY(e.pos.y + EYE_Y);
    tmpB.copy(playerC).sub(tmpA);
    const d = tmpB.length();
    if (d < 1e-3) return true;
    tmpB.divideScalar(d);
    const hit = s.get(S.physics).raycast(tmpA, tmpB, d, player.character?.body ?? null);
    return !hit || hit.distance > d - 0.6;
  }

  // ───────── lanci ─────────
  /** Santuario, Cerchio Minimo e pugni del nemico (decisione pura in thinkTactics). */
  private tactics(e: Enemy, canAct: boolean, dt: number): void {
    const p = this.profile;
    if (!p || (!p.domain && p.melee <= 0)) return;
    const s = this.game.services;
    const domains = s.tryGet(S.domains);
    const localId = s.get(S.spells).casterId;
    const st = domains?.stateOf(e.id) ?? null;
    const ti = this.tIn;
    const dx = playerC.x - e.pos.x;
    const dz = playerC.z - e.pos.z;
    ti.dist = Math.hypot(dx, dz);
    ti.domainReady = !!domains && (!st || (st.phase === 'idle' && st.resonance >= 1));
    if (st && st.resonance < 1) ti.domainReady = false;
    const zone = domains?.activeAt(e.pos) ?? null;
    ti.inPlayerDomain = !!zone && zone.id === localId;
    ti.circleReady = !!domains && (!st || (st.circleTimer <= 0 && st.circleCooldown <= 0));
    ti.canAct = canAct;
    ti.dt = dt;
    thinkTactics(p, ti, e.tactics, e.rng, this.tOut);
    if (this.tOut.domain && domains) {
      // la zona copre sia lui sia te: centro spostato verso di te
      const k = ti.dist > 0.01 ? Math.min(ti.dist, DOMAIN_RADIUS * 0.6) / ti.dist : 0;
      domains.tryActivate(e.id, { x: e.pos.x + dx * k, y: e.pos.y, z: e.pos.z + dz * k });
    } else if (this.tOut.circle && domains) {
      domains.tryMinimalCircle(e.id);
    } else if (this.tOut.melee) {
      this.meleeStrike(e, localId, dx, dz, ti.dist);
    }
  }

  /** Pugno del nemico sul giocatore (lo scudo lo para, come un incantesimo). */
  private meleeStrike(e: Enemy, localId: string, dx: number, dz: number, dist: number): void {
    const s = this.game.services;
    const targets = s.get(S.targets);
    const target = targets.list().find((t) => t.id === localId);
    if (!target || dist < 0.01) return;
    const dir = tmpB.set(dx / dist, 0, dz / dist);
    target.center(tmpA);
    const hit: Hit = {
      castId: `${e.id}-pugno-${++this.meleeSeq}`,
      spellId: 'melee-enemy',
      casterId: e.id,
      damage: ENEMY_MELEE_DAMAGE * (this.profile?.power ?? 1),
      knockback: dir.clone().multiplyScalar(7).setY(2),
      slowSeconds: 0,
      point: tmpA.clone(),
      charge: 1,
    };
    const vfx = s.get(S.vfx);
    const audio = s.get(S.audio);
    if (target.warded() || target.shieldBlocks?.(dir)) {
      targets.applyBlocked(target, hit, false);
      vfx.burst('ward-hit', tmpA, { count: 0.8 });
      audio.play('ward', { position: tmpA, volume: 0.6 });
      return;
    }
    if (targets.apply(target, hit)) {
      vfx.burst('sparks', tmpA, { count: 1, color: this.profile?.colors.trim ?? '#ffd27a' });
      audio.play('punch-heavy', { position: tmpA, volume: 0.8 });
    }
  }

  private cast(e: Enemy, spellId: string, charge: number, aimYaw: number, aimPitch: number, lead: number): void {
    const s = this.game.services;
    const def = this.game.content.spells.get(spellId);
    if (!def) return;
    // stesse regole del giocatore: ricariche, cariche, stordito, silenziato
    if (!s.get(S.combat).tryCast(e.id, def).ok) return;
    const eff = def.effects[0];
    const beam = eff?.type === 'beam';
    const speedSpec = eff && (typeof eff.speed === 'number' || typeof eff.speed === 'function') ? (eff.speed as Scalar) : null;
    const speed = beam ? Infinity : speedSpec !== null ? evalScalar(speedSpec, { charge, elapsed: 0 }) : ENEMY_THREAT_SPEED;
    const gravity = !beam && typeof eff?.gravity === 'number' ? eff.gravity : 0;
    // origine: davanti al petto, verso il giocatore
    const origin = tmpA.copy(e.pos).setY(e.pos.y + EYE_Y - 0.15).addScaledVector(e.facing, 0.6);
    const dist = origin.distanceTo(playerC);
    const tof = beam ? 0 : dist / Math.max(1, speed);
    // mira: dove sarà il giocatore (anticipo del livello) + caduta del proiettile
    const aim = tmpB.copy(playerC).addScaledVector(playerVel, lead * tof);
    aim.y += 0.5 * gravity * tof * tof;
    const dir = aim.sub(origin).normalize();
    // errore di mira del livello: ruota attorno alla verticale e piega in alto/basso
    dir.applyAxisAngle(UP, aimYaw);
    dir.y += aimPitch;
    dir.normalize();
    const castId = `${e.id}-${++this.castSeq}`;
    s.get(S.spells).castRemote({
      castId,
      spellId,
      casterId: e.id,
      charge,
      origin: [origin.x, origin.y, origin.z],
      dir: [dir.x, dir.y, dir.z],
      point: null,
    });
  }

  // ───────── ciclo ─────────
  fixedUpdate(dt: number): void {
    const p = this.profile;
    if (!p || this.list.length === 0) return;
    this.vitals.fixedUpdate(dt);
    const s = this.game.services;
    const world = s.get(S.world);
    const player = s.get(S.player);
    const combat = s.get(S.combat);
    const casterId = s.get(S.spells).casterId;
    const hasPlayer = player.spawned && this.vitals.alive;
    if (player.spawned) {
      player.center(playerC);
      // velocità del giocatore (per l'anticipo), smorzata; un salto grande è un teletrasporto
      if (this.hasPrevPlayer && playerC.distanceToSquared(prevPlayerC) < 25) {
        tmpA.subVectors(playerC, prevPlayerC).divideScalar(dt);
        playerVel.lerp(tmpA, Math.min(1, dt * 10));
      } else playerVel.set(0, 0, 0);
      prevPlayerC.copy(playerC);
      this.hasPrevPlayer = true;
    }
    const limit = (world.def?.size ?? 200) * WORLD_LIMIT;
    const obstacles = world.obstacles;
    let attackers = 0;
    for (const e of this.list) if (!e.dead && e.mind.state === 'windup') attackers++;
    const inp = this.input;
    const out = this.out;

    for (const e of this.list) {
      if (e.dead) {
        e.deadT += dt;
        if (e.deadT > ENEMY_RESPAWN_S) this.respawn(e);
        continue;
      }
      const unit = combat.get(e.id);
      e.losT -= dt;
      if (e.losT <= 0) {
        e.losT = LOS_EVERY;
        e.los = hasPlayer && this.checkLos(e);
      }
      const mult = combat.moveSpeed(e.id);
      inp.x = e.pos.x;
      inp.z = e.pos.z;
      inp.homeX = e.home.x;
      inp.homeZ = e.home.z;
      inp.player = hasPlayer;
      inp.playerX = playerC.x;
      inp.playerZ = playerC.z;
      inp.hpFrac = unit ? unit.hp / unit.maxHp : 1;
      inp.threat = e.threat;
      inp.threatEta = e.threatEta;
      inp.canCast = !combat.stunned(e.id) && !combat.silenced(e.id);
      inp.canMove = mult > 0;
      inp.los = e.los;
      inp.mayAttack = attackers < p.maxAttackers;
      inp.dt = dt;
      e.threat = false;
      const wasWindup = e.mind.state === 'windup';
      thinkEnemy(e.mind, p, inp, e.rng, out);
      if (!wasWindup && e.mind.state === 'windup') attackers++;
      e.windup = out.windup;
      e.spell = out.spell;
      e.shield = out.shield;
      if (out.cast && hasPlayer) this.cast(e, out.cast, out.charge, out.aimYaw, out.aimPitch, out.lead);
      if (hasPlayer) this.tactics(e, inp.canCast, dt);

      // danno dei campi di forza (tornado, singolarità, vento), contato ogni tanto
      e.pushT += dt;
      if (e.pushT >= CREATURE_FIELD_TICK_S) {
        const dmg = fieldDamage(e.pushed);
        e.pushT = 0;
        e.pushed = 0;
        if (dmg > 0) {
          combat.damageRaw(e.id, dmg, casterId, 'field');
          e.rig.model.flinch(0.6);
          if (e.dead) continue;
        }
      }

      // movimento: le aure rallentano o fermano
      const k = Math.min(1, ACCEL * dt);
      e.vel.x += (out.vx * mult - e.vel.x) * k;
      e.vel.z += (out.vz * mult - e.vel.z) * k;
      if (e.kick.y !== 0) {
        e.vy += e.kick.y;
        e.kick.y = 0;
      }
      const drag = Math.exp(-KICK_DRAG * dt);
      e.kick.x *= drag;
      e.kick.z *= drag;
      e.pos.x += (e.vel.x + e.kick.x) * dt;
      e.pos.z += (e.vel.z + e.kick.z) * dt;
      // le strutture si aggirano
      for (const o of obstacles) {
        const dx = e.pos.x - o.x;
        const dz = e.pos.z - o.z;
        const d = Math.hypot(dx, dz);
        const minD = o.radius * 0.75 + RADIUS;
        if (d < minD && d > 1e-3) {
          e.pos.x = o.x + (dx / d) * minD;
          e.pos.z = o.z + (dz / d) * minD;
        }
      }
      // niente sovrapposizioni con gli altri nemici e col giocatore
      for (const o of this.list) {
        if (o === e || o.dead) continue;
        const dx = e.pos.x - o.pos.x;
        const dz = e.pos.z - o.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < SEPARATION && d > 1e-3) {
          e.pos.x += (dx / d) * (SEPARATION - d) * 0.5;
          e.pos.z += (dz / d) * (SEPARATION - d) * 0.5;
        }
      }
      if (player.spawned) {
        const dx = e.pos.x - playerC.x;
        const dz = e.pos.z - playerC.z;
        const d = Math.hypot(dx, dz);
        if (d < SEPARATION && d > 1e-3) {
          e.pos.x = playerC.x + (dx / d) * SEPARATION;
          e.pos.z = playerC.z + (dz / d) * SEPARATION;
        }
      }
      const r = Math.hypot(e.pos.x, e.pos.z);
      if (r > limit) {
        e.pos.x *= limit / r;
        e.pos.z *= limit / r;
      }
      // in aria: tornado, singolarità, esplosioni; ricadendo si fa male
      e.vy -= GRAVITY * dt;
      e.air += e.vy * dt;
      if (e.air <= 0) {
        const dmg = fallDamage(e.vy);
        if (dmg > 0) {
          combat.damageRaw(e.id, dmg, casterId, 'fall');
          e.rig.model.flinch(0.6);
          s.get(S.vfx).burst('dust', e.pos, { count: Math.min(2, dmg / 20) });
        }
        e.air = 0;
        e.vy = 0;
      }
      e.pos.y = world.heightAt(e.pos.x, e.pos.z) + e.air;

      // sguardo: verso il giocatore se lo vede, altrimenti dove va
      if (hasPlayer && e.mind.state !== 'patrol') {
        tmpA.set(playerC.x - e.pos.x, playerC.y - (e.pos.y + HALF_HEIGHT), playerC.z - e.pos.z);
        if (tmpA.lengthSq() > 1e-6) e.facing.copy(tmpA).normalize();
        this.turn(e, Math.atan2(tmpA.x, tmpA.z), dt);
      } else if (Math.hypot(e.vel.x, e.vel.z) > 0.3) {
        this.turn(e, Math.atan2(e.vel.x, e.vel.z), dt);
      }
    }
  }

  private turn(e: Enemy, want: number, dt: number): void {
    let d = want - e.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    e.yaw += d * Math.min(1, 10 * dt);
  }

  /** Grafica: modello, carica, scudo, barra della vita, caduta. */
  update(ctx: FrameContext): void {
    if (!this.profile) return;
    this.vitals.update();
    if (this.list.length === 0) return;
    const dt = ctx.realDt;
    const s = this.game.services;
    const combat = s.get(S.combat);
    const spells = this.game.content.spells;
    for (const e of this.list) {
      const rig = e.rig;
      rig.root.position.copy(e.pos);
      rig.pivot.rotation.y = e.yaw;
      e.animT += dt;
      if (e.dead) {
        rig.orb.visible = false;
        rig.shield.setRaised(false);
        rig.shield.update(dt);
        rig.bar.visible = false;
        // cade all'indietro, poi sparisce in un lampo
        const fall = Math.min(1, e.deadT / FALL_S);
        rig.pivot.rotation.x = -(fall * fall * Math.PI) / 2.2;
        if (!e.vanished && e.deadT > VANISH_S) {
          e.vanished = true;
          rig.root.visible = false;
          tmpA.copy(e.pos).setY(e.pos.y + 0.6);
          s.get(S.vfx).burst('cast-flash', tmpA, { count: 3, color: this.profile.colors.robe });
          s.get(S.vfx).burst('smoke', tmpA, { count: 1.2 });
          s.get(S.audio).play('boom-small', { position: tmpA, volume: 0.6 });
        }
        continue;
      }
      rig.pivot.rotation.x = 0;
      const sp = Math.hypot(e.vel.x, e.vel.z);
      e.speed += (sp - e.speed) * Math.min(1, dt * 8);
      rig.model.animate(e.animT, e.speed, e.windup);
      // carica visibile: sfera del colore dell'incantesimo sulla punta del bastone
      if (e.windup > 0 && e.spell) {
        const def = spells.get(e.spell);
        if (def) rig.orbMat.color.set(def.color);
        rig.model.staffTip.getWorldPosition(rig.orb.position);
        rig.orb.scale.setScalar(0.18 + e.windup * 0.5);
        rig.orb.visible = true;
        // telegrafo a terra: anello del colore dell'incantesimo che si riempie con la carica
        e.mark ??= s.get(S.vfx).marks.acquire();
        e.mark.set(e.pos.x, e.pos.y, e.pos.z, 1.3, def?.color ?? '#ff6a4a', e.windup, 0.9);
      } else rig.orb.visible = false;
      // scudo davanti a lui, verso il giocatore
      rig.shield.setRaised(e.shield);
      tmpA.copy(e.pos).setY(e.pos.y + HALF_HEIGHT).addScaledVector(e.facing, 0.75);
      rig.shield.mesh.position.copy(tmpA);
      rig.shield.mesh.lookAt(tmpB.copy(tmpA).add(e.facing));
      rig.shield.update(dt);
      // barra della vita
      const unit = combat.get(e.id);
      rig.bar.visible = true;
      setEnemyBar(rig, unit ? unit.hp / unit.maxHp : 1);
    }
  }

  /** Testo che sale sopra il nemico (es. "Parato"). */
  private floatText(e: Enemy, text: string): void {
    const s = this.game.services;
    tmpC.copy(e.pos).setY(e.pos.y + HALF_HEIGHT * 2 + 0.5).project(s.get(S.render).camera);
    if (tmpC.z > 1 || Math.abs(tmpC.x) > 1.2 || Math.abs(tmpC.y) > 1.2) return;
    s.get(S.hud).floatNumber(text, (tmpC.x + 1) / 2, (1 - tmpC.y) / 2, 'info');
  }
}
