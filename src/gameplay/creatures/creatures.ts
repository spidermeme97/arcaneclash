// Creature della sandbox: le fa nascere dal mondo, le muove sul terreno seguendo il loro cervello
// (src/combat/creatures.ts), le registra come bersagli e combattenti (così gelo, fuoco, numeri volanti e
// spinte degli incantesimi funzionano come su tutto il resto), e gestisce cariche, morte e ricomparsa.
import * as THREE from 'three';
import type { GameContext } from '../../game/context';
import { S } from '../../game/context';
import type { CreatureDefinition, WorldDefinition } from '../../sdk';
import type { FrameContext } from '../../kernel/loop';
import { Rng } from '../../kernel/rng';
import { log } from '../../kernel/log';
import {
  CREATURE_CHARGE_LIFT,
  CREATURE_CHARGE_PUSH,
  CREATURE_HERD_ALARM_R,
  CREATURE_RESPAWN_S,
  chargeLanded,
  createMind,
  fallDamage,
  fieldDamage,
  CREATURE_FIELD_TICK_S,
  setDead,
  thinkCreature,
  type BrainInput,
  type BrainOutput,
  type CreatureBrainParams,
  type CreatureMind,
} from '../../combat';
import type { Hit } from '../targets';
import { t, loc } from '../../systems/ui/i18n';
import { buildCreatureRig, disposeRig, type CreatureRig } from './models';

const GRAVITY = 20;
/** quanto in fretta la velocità raggiunge quella voluta (1/s) */
const ACCEL = 4;
const CHARGE_ACCEL = 9;
/** attrito sulle spinte degli incantesimi (1/s) */
const KICK_DRAG = 2.5;
/** i campi di forza sono tarati sul mago (pesante): le creature leggere reagiscono di più */
const PUSH_GAIN = 2.2;
/** le spinte verso l'alto contano di più: un tornado deve sollevare davvero un bufalo */
const LIFT_GAIN = 1.7;
/** quanto lontano dal centro può andare una creatura (frazione della dimensione del mondo) */
const WORLD_LIMIT = 0.4;
/** ogni quanto (s) chi carica o il gigante sfondano le strutture che hanno davanti */
const SMASH_EVERY = 0.12;
const HIT_FLASH_S = 0.14;

interface Creature {
  id: string;
  def: CreatureDefinition;
  params: CreatureBrainParams;
  mind: CreatureMind;
  rng: Rng;
  rig: CreatureRig;
  herd: number;
  home: { x: number; z: number };
  pos: THREE.Vector3;
  /** velocità di camminata (piano) */
  vel: THREE.Vector3;
  /** spinte di incantesimi e urti (si smorzano) */
  kick: THREE.Vector3;
  /** altezza sopra il terreno e velocità verticale (salti, tornado) */
  air: number;
  vy: number;
  yaw: number;
  hurt: boolean;
  alarmed: boolean;
  charging: boolean;
  dead: boolean;
  deadT: number;
  partsLost: number;
  walkPhase: number;
  smashT: number;
  /** spinta dei campi di forza accumulata (m/s) e tempo dall'ultimo conteggio del danno */
  pushed: number;
  pushT: number;
  flashT: number;
  untarget: (() => void) | null;
}

const toP = new THREE.Vector3();
const front = new THREE.Vector3();
const kickDir = new THREE.Vector3();
const partPos = new THREE.Vector3();
const playerC = new THREE.Vector3();

export class CreatureSystem {
  private list: Creature[] = [];
  private readonly input: BrainInput = { x: 0, z: 0, homeX: 0, homeZ: 0, playerX: 0, playerZ: 0, player: false, hurt: false, alarmed: false, dt: 0 };
  private readonly out: BrainOutput = { vx: 0, vz: 0, charging: false };
  private world: WorldDefinition | null = null;

  constructor(private game: GameContext) {
    game.events.on('combat', (e) => {
      if (e.type !== 'death') return;
      const c = this.list.find((x) => x.id === e.targetId);
      if (c && !c.dead) this.kill(c);
    });
  }

  get count(): number {
    return this.list.length;
  }

  /** Fa nascere le creature del mondo (togliendo quelle di prima). */
  spawnFor(world: WorldDefinition): void {
    this.clear();
    this.world = world;
    const scene = this.game.services.get(S.render).scene;
    let herd = 0;
    for (const group of world.creatures) {
      const def = this.game.content.creatures.get(group.kind);
      if (!def) {
        log.error('creatures', `creatura "${group.kind}" sconosciuta: branco saltato`);
        continue;
      }
      for (let i = 0; i < group.count; i++) {
        const rng = new Rng(`${world.seed}:${group.kind}:${herd}:${i}`);
        const a = rng.range(0, Math.PI * 2);
        const r = Math.sqrt(rng.next()) * group.radius;
        const id = `creature:${group.kind}:${herd}:${i}`;
        const rig = buildCreatureRig(def);
        scene.add(rig.root);
        const c: Creature = {
          id, def, rig, rng, herd,
          params: {
            behavior: def.behavior,
            walkSpeed: def.walkSpeed,
            runSpeed: def.runSpeed,
            chargeSpeed: def.chargeSpeed,
            alertRadius: def.alertRadius,
            angerToCharge: def.angerToCharge,
            wanderRadius: def.wanderRadius,
          },
          mind: createMind(),
          home: { x: group.at[0], z: group.at[1] },
          pos: new THREE.Vector3(group.at[0] + Math.cos(a) * r, 0, group.at[1] + Math.sin(a) * r),
          vel: new THREE.Vector3(),
          kick: new THREE.Vector3(),
          air: 0, vy: 0, yaw: rng.range(0, Math.PI * 2),
          hurt: false, alarmed: false, charging: false, dead: false, deadT: 0, partsLost: 0,
          walkPhase: rng.range(0, 6), smashT: 0, pushed: 0, pushT: 0, flashT: 0, untarget: null,
        };
        c.mind.timer = rng.range(0.5, 4);
        this.register(c);
        this.list.push(c);
      }
      herd++;
    }
  }

  private register(c: Creature): void {
    const s = this.game.services;
    s.get(S.combat).ensure(c.id, { maxHp: c.def.hp });
    const sc = c.def.scale;
    c.untarget = s.get(S.targets).add({
      id: c.id,
      authoritative: true,
      radius: c.def.radius * sc,
      halfHeight: (c.def.height * sc) / 2,
      center: (out) => out.copy(c.pos).setY(c.pos.y + (c.def.height * sc) / 2),
      warded: () => false,
      onHit: (hit) => this.onHit(c, hit),
      // campi di forza: spostano (secondo quanto è leggera) e fanno male (a tutte, anche al gigante)
      push: (dv) => {
        if (c.dead) return;
        const k = PUSH_GAIN * c.def.pushable;
        c.kick.x += dv.x * k;
        c.kick.y += dv.y * k * LIFT_GAIN;
        c.kick.z += dv.z * k;
        c.pushed += dv.length();
      },
    });
  }

  private onHit(c: Creature, hit: Hit): void {
    if (c.dead) return;
    const combat = this.game.services.get(S.combat);
    combat.hit(c.id, hit);
    c.hurt = true;
    c.flashT = HIT_FLASH_S;
    if (hit.knockback.lengthSq() > 0) c.kick.addScaledVector(hit.knockback, c.def.pushable * 0.6);
    // il branco si spaventa
    for (const o of this.list) {
      if (o !== c && o.herd === c.herd && !o.dead && o.pos.distanceTo(c.pos) < CREATURE_HERD_ALARM_R) o.alarmed = true;
    }
    this.loseParts(c);
  }

  /** Il gigante perde un pezzo ogni volta che la vita scende sotto una soglia. */
  private loseParts(c: Creature): void {
    const parts = c.rig.parts;
    if (parts.length === 0) return;
    const unit = this.game.services.get(S.combat).get(c.id);
    if (!unit) return;
    const frac = unit.hp / unit.maxHp;
    const should = Math.min(parts.length, Math.floor((1 - frac) * (parts.length + 1)));
    const vfx = this.game.services.get(S.vfx);
    while (c.partsLost < should) {
      const p = parts[c.partsLost]!;
      p.getWorldPosition(partPos);
      p.visible = false;
      vfx.burst('dust', partPos, { count: 2 });
      vfx.burst('sparks', partPos, { count: 0.6, color: c.def.colors.body });
      this.game.services.get(S.audio).play('crack', { position: partPos, volume: 0.9 });
      c.partsLost++;
    }
  }

  private kill(c: Creature): void {
    c.dead = true;
    c.deadT = 0;
    c.charging = false;
    setDead(c.mind, true);
    c.vel.set(0, 0, 0);
    const s = this.game.services;
    s.get(S.audio).play(c.def.model === 'giant' ? 'boom' : 'debris', { position: c.pos, volume: 0.8 });
    if (c.def.model === 'giant') {
      // crolla: via tutti i pezzi rimasti, polvere e un colpo di terremoto
      for (const p of c.rig.parts) p.visible = false;
      c.rig.body.visible = false;
      for (const l of c.rig.legs) l.visible = false;
      partPos.copy(c.pos).setY(c.pos.y + 2.5);
      s.get(S.vfx).burst('dust', partPos, { count: 4 });
      s.get(S.player).addTrauma(0.35);
    }
    this.game.events.emit('toast', { text: t('creature.down', { name: loc(c.def.name) }) });
  }

  private revive(c: Creature): void {
    const a = c.rng.range(0, Math.PI * 2);
    c.pos.set(c.home.x + Math.cos(a) * 3, 0, c.home.z + Math.sin(a) * 3);
    c.vel.set(0, 0, 0);
    c.kick.set(0, 0, 0);
    c.air = 0;
    c.vy = 0;
    c.dead = false;
    c.partsLost = 0;
    c.hurt = false;
    c.alarmed = false;
    setDead(c.mind, false);
    c.rig.pivot.rotation.set(0, 0, 0);
    c.rig.body.visible = true;
    for (const l of c.rig.legs) l.visible = true;
    for (const p of c.rig.parts) p.visible = true;
    this.game.services.get(S.combat).reset(c.id);
  }

  /** Tutte di nuovo vive, a casa (tasto R della sandbox). */
  resetAll(): void {
    for (const c of this.list) this.revive(c);
  }

  clear(): void {
    const s = this.game.services;
    for (const c of this.list) {
      c.untarget?.();
      s.get(S.combat).remove(c.id);
      disposeRig(c.rig);
    }
    this.list.length = 0;
    this.world = null;
  }

  fixedUpdate(dt: number): void {
    if (this.list.length === 0 || !this.world) return;
    const s = this.game.services;
    const world = s.get(S.world);
    const player = s.get(S.player);
    const combat = s.get(S.combat);
    const pieces = s.get(S.pieces);
    const inp = this.input;
    const out = this.out;
    const hasPlayer = player.spawned;
    if (hasPlayer) player.center(playerC);
    const limit = this.world.size * WORLD_LIMIT;
    const obstacles = world.obstacles;

    for (const c of this.list) {
      if (c.dead) {
        c.deadT += dt;
        if (c.deadT > CREATURE_RESPAWN_S) this.revive(c);
        continue;
      }
      // cervello
      inp.x = c.pos.x;
      inp.z = c.pos.z;
      inp.homeX = c.home.x;
      inp.homeZ = c.home.z;
      inp.playerX = playerC.x;
      inp.playerZ = playerC.z;
      inp.player = hasPlayer;
      inp.hurt = c.hurt;
      inp.alarmed = c.alarmed;
      inp.dt = dt;
      c.hurt = false;
      c.alarmed = false;
      thinkCreature(c.mind, c.params, inp, c.rng, out);
      // danno dei campi di forza, contato ogni tanto
      c.pushT += dt;
      if (c.pushT >= CREATURE_FIELD_TICK_S) {
        const dmg = fieldDamage(c.pushed);
        c.pushT = 0;
        c.pushed = 0;
        if (dmg > 0) {
          combat.damageRaw(c.id, dmg, s.get(S.spells).casterId, 'field');
          c.hurt = true;
          c.flashT = HIT_FLASH_S;
          this.loseParts(c);
          if (c.dead) continue;
        }
      }
      c.charging = out.charging;

      // movimento: le aure (gelo, congelato) rallentano o fermano
      const mult = combat.moveSpeed(c.id);
      const k = Math.min(1, (out.charging ? CHARGE_ACCEL : ACCEL) * dt);
      c.vel.x += (out.vx * mult - c.vel.x) * k;
      c.vel.z += (out.vz * mult - c.vel.z) * k;
      const drag = Math.exp(-KICK_DRAG * dt);
      // le spinte verso l'alto si sommano: un tornado (tante piccole spinte) solleva davvero
      if (c.kick.y !== 0) {
        c.vy += c.kick.y;
        c.kick.y = 0;
      }
      c.kick.x *= drag;
      c.kick.z *= drag;
      c.pos.x += (c.vel.x + c.kick.x) * dt;
      c.pos.z += (c.vel.z + c.kick.z) * dt;

      // le strutture si aggirano, tranne quando si carica (o si è il gigante): allora si sfondano
      const smasher = out.charging || c.def.behavior === 'giant';
      if (!smasher) {
        for (const o of obstacles) {
          const dx = c.pos.x - o.x;
          const dz = c.pos.z - o.z;
          const d = Math.hypot(dx, dz);
          const minD = o.radius * 0.75 + c.def.radius;
          if (d < minD && d > 1e-3) {
            c.pos.x = o.x + (dx / d) * minD;
            c.pos.z = o.z + (dz / d) * minD;
          }
        }
      } else if (c.vel.lengthSq() > 0.25) {
        c.smashT -= dt;
        if (c.smashT <= 0) {
          c.smashT = SMASH_EVERY;
          const sc = c.def.scale;
          const reach = c.def.radius * sc;
          front.set(Math.sin(c.yaw), 0, Math.cos(c.yaw)).multiplyScalar(reach).add(c.pos);
          front.y += c.def.behavior === 'giant' ? 0.8 : 0.9;
          pieces.explode(front, reach + 0.4, c.def.behavior === 'giant' ? 3 : 5, 0.3, 0);
        }
      }
      // dentro il mondo
      const r = Math.hypot(c.pos.x, c.pos.z);
      if (r > limit) {
        c.pos.x *= limit / r;
        c.pos.z *= limit / r;
      }

      // in aria: salti del cervo in fuga, tornado
      if (c.def.hops && c.mind.state === 'flee' && c.air <= 0 && mult > 0.5) c.vy = 4.2;
      c.vy -= GRAVITY * dt;
      c.air += c.vy * dt;
      if (c.air <= 0) {
        // ricade: se lanciata in alto (tornado, singolarità, esplosione) si fa male
        const dmg = fallDamage(c.vy);
        if (dmg > 0) {
          combat.damageRaw(c.id, dmg, s.get(S.spells).casterId, 'fall');
          c.hurt = true;
          c.flashT = HIT_FLASH_S;
          this.loseParts(c);
          s.get(S.vfx).burst('dust', c.pos, { count: Math.min(2, dmg / 20) });
        }
        c.air = 0;
        c.vy = 0;
      }
      c.pos.y = world.heightAt(c.pos.x, c.pos.z) + c.air;

      // direzione: verso dove va
      const sp = Math.hypot(c.vel.x, c.vel.z);
      if (sp > 0.3) {
        const want = Math.atan2(c.vel.x, c.vel.z);
        let d = want - c.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        c.yaw += d * Math.min(1, (c.def.behavior === 'giant' ? 2 : 6) * dt);
      }

      // contatto col giocatore
      if (hasPlayer) {
        toP.set(playerC.x - c.pos.x, 0, playerC.z - c.pos.z);
        const d = toP.length();
        const touch = c.def.radius * c.def.scale + 0.55;
        const verticalOk = playerC.y > c.pos.y - 1 && playerC.y < c.pos.y + c.def.height * c.def.scale + 0.5;
        if (d < touch && verticalOk && d > 1e-3) {
          toP.divideScalar(d);
          if (out.charging) {
            kickDir.copy(toP).multiplyScalar(CREATURE_CHARGE_PUSH).setY(CREATURE_CHARGE_LIFT);
            player.knockback(kickDir);
            player.addTrauma(0.45);
            s.get(S.audio).play('boom-small', { position: c.pos, volume: 0.9 });
            chargeLanded(c.mind);
          } else {
            // si scansa: la creatura non attraversa il giocatore
            c.pos.x -= toP.x * (touch - d);
            c.pos.z -= toP.z * (touch - d);
          }
        }
      }
    }
  }

  /** Grafica: posizione, passo, colpi e caduta. */
  update(ctx: FrameContext): void {
    const dt = ctx.realDt;
    for (const c of this.list) {
      const rig = c.rig;
      rig.root.position.copy(c.pos);
      rig.root.rotation.y = c.yaw;
      if (c.dead) {
        // si inclina e cade di lato, poi affonda prima di ricomparire
        const fall = Math.min(1, c.deadT / 0.7);
        rig.pivot.rotation.z = (fall * fall * Math.PI) / 2.2;
        if (c.deadT > CREATURE_RESPAWN_S - 3) rig.root.position.y -= (c.deadT - (CREATURE_RESPAWN_S - 3)) * 0.8;
        continue;
      }
      const sp = Math.hypot(c.vel.x, c.vel.z);
      const stride = c.def.model === 'giant' ? 0.9 : c.def.model === 'stag' ? 2.2 : 1.8;
      c.walkPhase += sp * dt * stride;
      const amp = Math.min(0.75, sp * 0.25);
      for (let i = 0; i < rig.legs.length; i++) {
        // zampe opposte in diagonale (trotto); il gigante alterna le due gambe
        const phase = rig.legs.length === 4 ? (i === 0 || i === 3 ? 0 : Math.PI) : i * Math.PI;
        rig.legs[i]!.rotation.x = Math.sin(c.walkPhase + phase) * amp;
      }
      for (let i = 0; i < rig.arms.length; i++) rig.arms[i]!.rotation.x = Math.sin(c.walkPhase + Math.PI * (i + 1)) * amp * 0.8;
      rig.body.position.y = Math.abs(Math.sin(c.walkPhase)) * amp * (c.def.model === 'giant' ? 0.15 : 0.08);
      // testa bassa a pascolare quando sta ferma, alta e tesa quando scappa o carica
      if (rig.head) {
        const target = c.mind.state === 'idle' && c.def.behavior === 'herd' ? 0.5 : c.charging ? 0.25 : 0;
        rig.head.rotation.x += (target - rig.head.rotation.x) * Math.min(1, dt * 4);
      }
      // lampo quando viene colpita
      if (c.flashT > 0) {
        c.flashT -= dt;
        rig.flash.emissive.setRGB(0.9, 0.25, 0.15);
        rig.flash.emissiveIntensity = Math.max(0, c.flashT / HIT_FLASH_S);
      } else if (rig.flash.emissiveIntensity !== 0) {
        rig.flash.emissiveIntensity = 0;
      }
    }
  }
}
