// Primitive di effetto. Ogni incantesimo in content/spells è una composizione di queste.
// Per aggiungerne una: definePrimitive({ type, schema, spawn }) e registrala in ALL_PRIMITIVES.
import * as THREE from 'three';
import { z } from 'zod';
import { effectSpecSchema, evalScalar, scalar, type EffectSpec, type Scalar } from '../../sdk';
import { S } from '../../game/context';
import type { SoundId } from '../../adapters/audio/audio';
import type { EffectContext } from './types';
import { definePrimitive } from './types';
import { hitstop } from '../hitstop';
import { t as t_ } from '../../systems/ui/i18n';
import { ENV_CONDUCT_DAMAGE, ENV_CONDUCT_RADIUS, ENV_STEAM_RADIUS_MULT, REFLECT_DAMAGE_MULT, REFLECT_SPEED_MULT } from '../../combat/rules';
import { groundReaction, type GroundElement } from '../../combat/environment';

const SOUNDS = ['whoosh', 'boom', 'boom-small', 'crack', 'freeze', 'wind', 'charge', 'grow', 'rewind', 'debris', 'magic', 'ward', 'vortex', 'hurt'] as const;
const sound = z.enum(SOUNDS);
const children = z.array(effectSpecSchema).default([]);

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const dirTmp = new THREE.Vector3();
const fieldDv = new THREE.Vector3();

/**
 * Proiettili in volo, visibili ai campi di forza: il Vento li respinge, il Tornado li fa girare,
 * la Singolarità li risucchia. Un proiettile deviato da un campo altrui "cambia padrone"
 * e può colpire chi l'aveva lanciato.
 */
export interface LiveProjectile {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** direzione di lancio originale */
  dir0: THREE.Vector3;
  owner: string;
  /** spento da un campo (Soglia): si dissolve senza effetti all'impatto */
  fizzle?: boolean;
}
const liveProjectiles = new Set<LiveProjectile>();
/** Proiettili in volo (per le primitive che li toccano da fuori, es. la Soglia). */
export function forEachLiveProjectile(fn: (p: LiveProjectile) => void): void {
  for (const p of liveProjectiles) fn(p);
}

/**
 * Sterzata verso un bersaglio (Segugio d'Ombra): ruota `vel` verso `to` al massimo di `turn` radianti,
 * senza cambiare la velocità. Pura: si testa da sola.
 */
export function steerToward(vel: THREE.Vector3, from: THREE.Vector3, to: THREE.Vector3, turn: number): void {
  const speed = vel.length();
  if (speed < 1e-6 || turn <= 0) return;
  steerWant.subVectors(to, from);
  if (steerWant.lengthSq() < 1e-6) return;
  steerWant.normalize();
  steerCur.copy(vel).divideScalar(speed);
  const angle = Math.acos(THREE.MathUtils.clamp(steerCur.dot(steerWant), -1, 1));
  if (angle < 1e-4) return;
  if (turn >= angle) {
    vel.copy(steerWant).multiplyScalar(speed);
    return;
  }
  // rotazione vera (non una media di vettori): l'angolo girato è esattamente `turn`
  steerAxis.crossVectors(steerCur, steerWant);
  if (steerAxis.lengthSq() < 1e-10) steerAxis.set(0, 1, 0);
  steerQ.setFromAxisAngle(steerAxis.normalize(), turn);
  vel.copy(steerCur).applyQuaternion(steerQ).multiplyScalar(speed);
}
const steerAxis = new THREE.Vector3();
const steerQ = new THREE.Quaternion();
const steerWant = new THREE.Vector3();
const steerCur = new THREE.Vector3();
const homingTarget = new THREE.Vector3();
/** Quanto i campi di forza spingono i proiettili rispetto ai pezzi (sono leggeri). */
const PROJECTILE_FIELD_GAIN = 1.6;
/** ogni quanto un campo con `dps` infligge un colpo (s) */
const FIELD_TICK = 0.5;

function svc(ctx: EffectContext) {
  const s = ctx.game.services;
  return {
    render: s.get(S.render),
    physics: s.get(S.physics),
    pieces: s.get(S.pieces),
    vfx: s.get(S.vfx),
    audio: s.get(S.audio),
    world: s.get(S.world),
    targets: s.get(S.targets),
    player: s.get(S.player),
    rewind: s.get(S.rewind),
    spells: s.get(S.spells),
  };
}

/** Reazione dell'ambiente nel punto (elemento × terreno bruciato). Vedi src/combat/environment.ts. */
function reactGround(ctx: EffectContext, at: THREE.Vector3, element: GroundElement, r: number): void {
  const { world, vfx, audio, targets } = svc(ctx);
  const near = at.y - world.heightAt(at.x, at.z) < Math.max(1.2, r);
  const kind = groundReaction(element, near ? world.scorch.sample(at.x, at.z) : 0, near);
  if (kind === 'steam') {
    const rr = r * ENV_STEAM_RADIUS_MULT;
    world.scorch.heal(at.x, at.z, rr, 1);
    vfx.burst('smoke', at, { count: Math.min(2.5, 0.8 + rr / 3), color: '#e8f0f4' });
    audio.play('wind', { position: at, volume: 0.5, pitch: 1.6 });
  } else if (kind === 'conduct') {
    vfx.burst('lightning-burst', at, { count: 1.5 });
    vfx.shockwave(at, ENV_CONDUCT_RADIUS, themeColor(ctx, 'theme:lightning'), 0.4);
    audio.play('spark', { position: at, volume: 0.7 });
    for (const { target } of targets.inRadius(at, ENV_CONDUCT_RADIUS, null)) {
      targets.apply(target, {
        castId: `${ctx.cast.castId}:g`, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: ctx.cast.casterId,
        damage: ENV_CONDUCT_DAMAGE, knockback: new THREE.Vector3(), slowSeconds: 0, point: at.clone(),
      });
    }
  } else if (kind === 'kindle') {
    world.burnGround(at.x, at.z, r * 1.3, 0.5);
    vfx.burst('leaves', at, { count: 0.8 });
  }
}

function sc(v: Scalar, ctx: EffectContext, elapsed = 0): number {
  return evalScalar(v, { charge: ctx.cast.charge, elapsed });
}

function themeColor(ctx: EffectContext, key: string | undefined): string {
  if (!key) return ctx.cast.color;
  if (key.startsWith('#')) return key;
  return `#${svc(ctx).vfx.color(key).getHexString()}`;
}

/** Scossa e flash proporzionali alla distanza dal giocatore locale. */
function feel(ctx: EffectContext, at: THREE.Vector3, shake: number, flash: number, radius: number): void {
  const { player, render } = svc(ctx);
  if (!player.spawned) return;
  const d = player.center(tmp2).distanceTo(at);
  const k = Math.max(0, 1 - d / (radius * 6 + 10));
  player.addTrauma(shake * k);
  if (flash > 0 && k > 0) render.flash(flash * k * (ctx.game.settings.get().reduceFlashes ? 0.25 : 1));
  // onda d'urto a schermo per le esplosioni vere (la forza cala con la distanza)
  if (radius >= 2 && k > 0) render.distort(at, radius * 1.4, 0.5 + 0.6 * k, 0.4 + radius * 0.03);
  // esplosioni grosse e vicine: breve fermo-immagine
  if (radius >= 4 && k > 0.35) hitstop(ctx.game.loop, 35 + 30 * k);
}

// ───────────────────────────── proiettile ─────────────────────────────
export const projectile = definePrimitive({
  type: 'projectile',
  childKeys: ['onImpact'],
  schema: z.object({
    type: z.literal('projectile'),
    speed: scalar,
    gravity: z.number().default(0),
    radius: z.number().default(0.3),
    size: scalar.default(0.25),
    maxDistance: z.number().default(150),
    trail: z.string().default('arcane-trail'),
    color: z.string().optional(),
    sound: sound.default('whoosh'),
    damage: scalar.default(0),
    knockback: z.number().default(0),
    /** inseguimento: radianti al secondo di sterzata verso il bersaglio più vicino (0 = dritto) */
    homing: z.number().min(0).default(0),
    /** raggio entro cui l'inseguimento cerca un bersaglio */
    homingRange: z.number().positive().default(40),
    /** resta a quest'altezza dal terreno (es. un segugio che corre), 0 = libero */
    hug: z.number().min(0).default(0),
    onImpact: children,
  }),
  spawn(p, ctx) {
    const { physics, vfx, audio, targets, player, world } = svc(ctx);
    const pos = ctx.cast.origin.clone();
    const vel = ctx.cast.dir.clone().multiplyScalar(sc(p.speed, ctx));
    const color = themeColor(ctx, p.color);
    const orb = vfx.orb(color, sc(p.size, ctx));
    orb.setPosition(pos);
    // scia a nastro del colore dell'incantesimo; le particelle della scia restano, più rade, come scintille
    const ribbon = vfx.trail(color, sc(p.size, ctx) * 0.9);
    ribbon.push(pos);
    let trailTick = 0;
    let reflectMult = 1;
    audio.play(p.sound, { position: pos, volume: 0.6 });
    let exclude = ctx.cast.isLocal ? (player.character?.body ?? null) : null;
    let travelled = 0;
    let done = false;
    const next = new THREE.Vector3();
    const live: LiveProjectile = { pos, vel, dir0: ctx.cast.dir.clone(), owner: ctx.cast.casterId };
    liveProjectiles.add(live);

    const impact = (at: THREE.Vector3, normal: THREE.Vector3) => {
      done = true;
      liveProjectiles.delete(live);
      ctx.spawn(p.onImpact as EffectSpec[], at, normal);
    };

    return {
      update(dt) {
        if (done) return false;
        if (live.fizzle) {
          // fermato da un campo: si spegne senza esplodere
          vfx.burst('ward-hit', pos);
          done = true;
          liveProjectiles.delete(live);
          return false;
        }
        if (p.homing > 0) {
          let best = p.homingRange * p.homingRange;
          let found = false;
          for (const t of targets.list()) {
            if (t.id === live.owner) continue;
            const d2 = t.center(tmp).distanceToSquared(pos);
            if (d2 < best) {
              best = d2;
              homingTarget.copy(tmp);
              found = true;
            }
          }
          if (found) steerToward(vel, pos, homingTarget, p.homing * dt);
        }
        if (p.hug > 0) {
          // corre sul terreno: l'altezza segue il suolo, la velocità resta orizzontale
          const gy = world.heightAt(pos.x, pos.z) + p.hug;
          vel.y = (gy - pos.y) * 8;
        }
        vel.y -= p.gravity * dt;
        next.copy(pos).addScaledVector(vel, dt);
        const step = next.distanceTo(pos);
        // 1) maghi (duello)
        const owner = live.owner;
        const t = targets.segmentHit(pos, next, p.radius, owner);
        if (t) {
          if (t.warded()) {
            vfx.burst('ward-hit', next);
            audio.play('ward', { position: next });
            done = true;
            liveProjectiles.delete(live);
            return false;
          }
          dirTmp.copy(vel).normalize();
          if (t.shieldBlocks?.(dirTmp)) {
            // parata perfetta: il proiettile torna indietro, più forte, e ora è del difensore
            if (t.reflects?.() && t.id !== owner) {
              const at = next.clone().addScaledVector(dirTmp, -0.35);
              targets.applyBlocked(t, {
                castId: ctx.cast.castId, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: owner, damage: 0,
                knockback: new THREE.Vector3(), slowSeconds: 0, point: at.clone(),
              }, false);
              vfx.burst('ward-hit', at);
              audio.play('reflect', { position: at });
              if (t.id === ctx.game.services.get(S.spells).casterId) ctx.game.services.get(S.hud).message(t_('reflect.done'), 700);
              ctx.game.services.get(S.render).impact(2, color);
              vel.negate().multiplyScalar(REFLECT_SPEED_MULT);
              live.owner = t.id;
              exclude = t.id === ctx.game.services.get(S.spells).casterId ? (player.character?.body ?? null) : null;
              reflectMult *= REFLECT_DAMAGE_MULT;
              pos.copy(at);
              orb.setPosition(pos);
              return true;
            }
            // parato dallo scudo: il proiettile scoppia SULLO scudo (che assorbe il colpo)
            const at = next.clone().addScaledVector(dirTmp, -0.35);
            vfx.burst('ward-hit', at);
            audio.play('ward', { position: at });
            targets.applyBlocked(t, {
              castId: ctx.cast.castId, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: owner, damage: sc(p.damage, ctx),
              knockback: dirTmp.clone().multiplyScalar(p.knockback * 0.3), slowSeconds: 0, point: at.clone(),
            }, false);
            impact(at, dirTmp.clone().negate());
            return false;
          }
          const dmg = sc(p.damage, ctx) * reflectMult;
          if (dmg > 0 || p.knockback > 0) {
            targets.apply(t, {
              castId: ctx.cast.castId, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: owner, damage: dmg,
              knockback: vel.clone().normalize().multiplyScalar(p.knockback), slowSeconds: 0, point: next.clone(),
            });
          }
          impact(t.center(new THREE.Vector3()), vel.clone().normalize().negate());
          return false;
        }
        // 2) mondo
        const dir = tmp.copy(vel).normalize();
        const hit = physics.raycast(pos, dir, step + p.radius, exclude);
        if (hit) {
          const at = new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z);
          orb.setPosition(at);
          impact(at, new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z));
          return false;
        }
        pos.copy(next);
        orb.setPosition(pos);
        ribbon.push(pos);
        if ((trailTick++ & 1) === 0) vfx.burst(p.trail, pos);
        travelled += step;
        if (travelled > p.maxDistance) {
          impact(pos.clone(), new THREE.Vector3(0, 1, 0));
          return false;
        }
        return true;
      },
      dispose: () => {
        liveProjectiles.delete(live);
        orb.dispose();
        ribbon.release();
      },
    };
  },
});

// ───────────────────────────── esplosione ─────────────────────────────
export const explosion = definePrimitive({
  type: 'explosion',
  schema: z.object({
    type: z.literal('explosion'),
    radius: scalar,
    /** variazione di velocità impressa ai pezzi (m/s) */
    force: scalar,
    upward: z.number().default(0.5),
    burn: z.number().default(0.5),
    scorch: z.boolean().default(true),
    damage: scalar.default(0),
    knockback: z.number().default(9),
    vfx: z.string().default('fire-burst'),
    smoke: z.boolean().default(true),
    light: z.string().default('theme:fire1'),
    sound: sound.default('boom'),
    shake: scalar.default(0.5),
    flash: z.number().default(0.25),
  }),
  spawn(p, ctx) {
    const { pieces, world, vfx, audio, targets, render } = svc(ctx);
    const at = ctx.at;
    const r = sc(p.radius, ctx);
    const force = sc(p.force, ctx);
    const n = pieces.explode(at, r, force, p.upward, p.burn);
    // combo: i pezzi congelati investiti si frantumano (prima il gelo li rendeva indistruttibili)
    if (pieces.lastShattered > 0) shatterFeedback(ctx, at, pieces.lastShattered);
    if (p.scorch && at.y - world.heightAt(at.x, at.z) < r) {
      if (p.vfx.startsWith('fire')) reactGround(ctx, at, 'fire', r);
      world.burnGround(at.x, at.z, r * 0.9, 0.8);
    }
    vfx.burst(p.vfx, at, { count: Math.min(2, 0.6 + r / 5) });
    vfx.burst('sparks', at);
    if (p.smoke) vfx.burst('smoke', at, { count: Math.min(2, r / 4) });
    if (n > 8) vfx.burst('dust', at, { count: 1.5 });
    vfx.shockwave(at, r * 1.4, themeColor(ctx, p.light));
    vfx.flashLight(at.clone().addScaledVector(ctx.normal, 1), themeColor(ctx, p.light), 60 + r * 20, r * 5, 0.5);
    audio.play(r > 4 ? p.sound : p.sound === 'boom' ? 'boom-small' : p.sound, { position: at, volume: Math.min(1, 0.5 + r / 8) });
    if (n > 10) audio.play('debris', { position: at, volume: 0.6 });
    feel(ctx, at, sc(p.shake, ctx), p.flash, r);
    render.camera.updateMatrixWorld();
    const dmg = sc(p.damage, ctx);
    for (const { target, dist } of targets.inRadius(at, r, null)) {
      const fall = Math.max(0, 1 - dist / (r + target.radius));
      if (fall <= 0) continue;
      // lo scudo a bolla protegge anche dai danni ad area (prima si aggirava mirando ai piedi)
      if (target.warded()) continue;
      const dir = target.center(new THREE.Vector3()).sub(at);
      const travel = dirTmp.copy(dir);
      dir.setY(0);
      // colpo diretto: la spinta segue la traiettoria dell'incantesimo
      if (dir.lengthSq() < 0.09) dir.set(ctx.cast.dir.x, 0, ctx.cast.dir.z);
      dir.normalize().setY(0.6).normalize();
      if (travel.lengthSq() < 0.09) travel.copy(ctx.cast.dir);
      const hit = {
        castId: ctx.cast.castId, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: ctx.cast.casterId,
        damage: Math.round(dmg * (0.4 + 0.6 * fall)), knockback: dir.multiplyScalar(p.knockback * fall), slowSeconds: 0, point: at.clone(),
      };
      if (target.shieldBlocks?.(travel)) {
        // scudo rivolto verso l'esplosione: passa solo una piccola parte del danno, spinta ridotta
        hit.damage = Math.round(hit.damage * 0.15);
        hit.knockback.multiplyScalar(0.3);
        targets.applyBlocked(target, hit, true);
        continue;
      }
      targets.apply(target, hit);
    }
    ctx.game.events.emit('spell.impact', { spellId: ctx.cast.spellId, point: [at.x, at.y, at.z], radius: r });
    if (n > 0) ctx.game.events.emit('debris.burst', { count: n, point: [at.x, at.y, at.z] });
  },
});

/** Ghiaccio frantumato: schegge, scricchiolio e un colpetto di camera. */
function shatterFeedback(ctx: EffectContext, at: THREE.Vector3, count: number): void {
  const { vfx, audio } = svc(ctx);
  vfx.burst('frost-burst', at, { count: Math.min(2.5, 0.8 + count / 12) });
  vfx.burst('sparks', at, { color: `#${vfx.color('frost').getHexString()}` });
  audio.play('crack', { position: at, volume: Math.min(1, 0.5 + count / 20) });
  feel(ctx, at, 0.25, 0.05, 3);
}

// ───────────────────────────── campo di forza ─────────────────────────────
export const forceField = definePrimitive({
  type: 'forceField',
  childKeys: ['endWith'],
  schema: z.object({
    type: z.literal('forceField'),
    mode: z.enum(['vortex', 'attract', 'push', 'lift']),
    radius: scalar,
    /** variazione di velocità al secondo (m/s²) */
    strength: scalar,
    duration: scalar,
    /** dove nasce: punto mirato, davanti al mago, sul mago */
    at: z.enum(['point', 'ahead', 'origin']).default('point'),
    ahead: z.number().default(5),
    /** segue la mira mentre l'incantesimo è tenuto */
    follow: z.boolean().default(false),
    moveSpeed: z.number().default(6),
    height: z.number().default(10),
    vfx: z.string().optional(),
    vfxRate: z.number().default(1),
    core: z.enum(['none', 'singularity']).default('none'),
    sound: z.enum(['none', 'wind', 'vortex']).default('none'),
    /** effetti alla fine (es. esplosione della singolarità) */
    endWith: children,
    affectsTargets: z.boolean().default(true),
    /** brucia i pezzi nel campo (quantità al secondo): il tornado di fuoco incendia ciò che solleva */
    burn: z.number().default(0),
    /** devia i proiettili in volo */
    affectsProjectiles: z.boolean().default(true),
    /** danno al secondo ai bersagli nel campo (a colpi ogni mezzo secondo; nel duello lo decide la vittima) */
    dps: scalar.default(0),
  }),
  spawn(p, ctx) {
    const { pieces, vfx, audio, targets, player } = svc(ctx);
    const center = new THREE.Vector3();
    const place = () => {
      if (p.at === 'point') return center.copy(ctx.cast.point ?? ctx.cast.origin.clone().addScaledVector(ctx.cast.dir, 15));
      if (p.at === 'ahead') return center.copy(ctx.cast.origin).addScaledVector(ctx.cast.dir, p.ahead);
      return ctx.casterCenter(center);
    };
    place();
    const goal = center.clone();
    const loop = p.sound === 'none' ? null : audio.loop(p.sound, center);
    const core = p.core === 'singularity' ? vfx.darkCore(themeColor(ctx, 'theme:arcane'), 0.3) : null;
    const duration = Math.min(sc(p.duration, ctx), ctx.cast.maxDuration);
    let elapsed = 0;
    let emit = 0;
    let tickT = 0;
    let tick = 0;
    const prev = center.clone();
    const dv = new THREE.Vector3();

    const end = () => {
      loop?.stop();
      core?.dispose();
      if (p.endWith.length) ctx.spawn(p.endWith as EffectSpec[], center.clone());
    };

    return {
      update(dt) {
        elapsed += dt;
        const isChannel = ctx.cast.maxDuration < 900;
        const channelEnded = isChannel && !ctx.cast.held;
        if (elapsed >= duration || channelEnded) {
          end();
          return false;
        }
        if (p.follow && ctx.cast.held) {
          if (p.at === 'point' && ctx.cast.point) goal.copy(ctx.cast.point);
          else if (p.at === 'ahead') goal.copy(ctx.cast.origin).addScaledVector(ctx.cast.dir, p.ahead);
          else ctx.casterCenter(goal);
          prev.copy(center);
          const d = goal.distanceTo(center);
          if (d > 0.01) center.lerp(goal, Math.min(1, (p.moveSpeed * dt) / d));
          if (p.vfx === 'vortex' || p.vfx === 'vortex-fire') vfx.moveVortex(prev, center, 6);
        }
        const r = sc(p.radius, ctx, elapsed);
        const s = sc(p.strength, ctx, elapsed) * dt;
        const ramp = Math.min(1, elapsed * 3);
        const field = (pos: { x: number; y: number; z: number }, out: { x: number; y: number; z: number }) => {
          const dx = pos.x - center.x;
          const dy = pos.y - center.y;
          const dz = pos.z - center.z;
          const dist = Math.hypot(dx, dz) || 0.001;
          const fall = Math.max(0, 1 - Math.hypot(dx, dy, dz) / r);
          switch (p.mode) {
            case 'vortex': {
              const h = Math.max(0, 1 - dy / p.height);
              out.x = (-dz / dist) * s * 1.2 * fall - (dx / dist) * s * 0.6 * fall;
              out.z = (dx / dist) * s * 1.2 * fall - (dz / dist) * s * 0.6 * fall;
              out.y = s * 1.4 * fall * h;
              break;
            }
            case 'attract': {
              const l = Math.hypot(dx, dy, dz) || 0.001;
              const k = s * Math.sqrt(fall) * ramp;
              out.x = (-dx / l) * k;
              out.y = (-dy / l) * k + s * 0.25 * fall;
              out.z = (-dz / l) * k;
              break;
            }
            case 'push': {
              const d = ctx.cast.dir;
              const l = Math.hypot(dx, dy, dz) || 0.001;
              const along = (dx * d.x + dy * d.y + dz * d.z) / l;
              if (along > 0.4) {
                out.x = d.x * s * fall;
                out.y = d.y * s * fall + s * 0.2 * fall;
                out.z = d.z * s * fall;
              }
              break;
            }
            case 'lift':
              out.y = s * fall;
              break;
          }
        };
        pieces.applyField(center, r, field);
        if (p.burn > 0) pieces.burnArea(center, r * 0.8, p.burn * dt);
        if (p.affectsProjectiles) {
          for (const lp of liveProjectiles) {
            if (lp.pos.distanceToSquared(center) > r * r) continue;
            fieldDv.set(0, 0, 0);
            field(lp.pos, fieldDv);
            if (fieldDv.lengthSq() < 1e-8) continue;
            lp.vel.addScaledVector(fieldDv, PROJECTILE_FIELD_GAIN);
            // respinto (ora torna indietro): è "nostro" e può colpire chi l'aveva lanciato
            if (lp.owner !== ctx.cast.casterId && lp.vel.dot(lp.dir0) < 0) lp.owner = ctx.cast.casterId;
          }
        }
        tickT += dt;
        if (tickT >= FIELD_TICK) {
          tickT -= FIELD_TICK;
          tick++;
          const dmg = sc(p.dps, ctx, elapsed) * FIELD_TICK;
          if (dmg > 0) {
            for (const { target } of targets.inRadius(center, r, ctx.cast.casterId)) {
              if (target.warded()) continue;
              targets.apply(target, {
                castId: `${ctx.cast.castId}:f${tick}`, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: ctx.cast.casterId,
                damage: Math.round(dmg * 10) / 10, knockback: new THREE.Vector3(), slowSeconds: 0, point: center.clone(),
              });
            }
          }
        }
        if (p.affectsTargets) {
          for (const { target } of targets.inRadius(center, r, ctx.cast.casterId)) {
            if (!target.authoritative || !target.push) continue;
            const c = target.center(new THREE.Vector3());
            dv.set(0, 0, 0);
            field(c, dv);
            target.push(dv.multiplyScalar(0.6));
          }
        }
        emit += dt * 60 * p.vfxRate;
        while (p.vfx && emit >= 1) {
          emit -= 1;
          vfx.burst(p.vfx, p.mode === 'push' ? ctx.cast.origin.clone().addScaledVector(ctx.cast.dir, 1) : center, { dir: ctx.cast.dir });
        }
        core?.setPosition(center);
        core?.setScale(0.3 + Math.min(1, elapsed) * 0.7 + Math.sin(elapsed * 20) * 0.03);
        loop?.setIntensity(0.5 + Math.min(1, elapsed));
        if (p.mode === 'vortex' || p.mode === 'attract') {
          const d = player.spawned ? player.center(tmp).distanceTo(center) : 99;
          player.addTrauma(dt * Math.max(0, 1 - d / (r * 3)) * 0.8);
        }
        return true;
      },
      dispose: () => {
        loop?.stop();
        core?.dispose();
      },
    };
  },
});

// ───────────────────────────── gelo ─────────────────────────────
export const freeze = definePrimitive({
  type: 'freeze',
  schema: z.object({ type: z.literal('freeze'), radius: scalar, duration: scalar, damage: scalar.default(0), slow: z.number().default(2.5) }),
  spawn(p, ctx) {
    const { pieces, vfx, audio, targets } = svc(ctx);
    const r = sc(p.radius, ctx);
    pieces.freeze(ctx.at, r, sc(p.duration, ctx));
    vfx.burst('frost-burst', ctx.at, { count: Math.min(2, 0.6 + r / 4) });
    vfx.shockwave(ctx.at, r, themeColor(ctx, 'theme:frost'), 0.7);
    vfx.flashLight(ctx.at, themeColor(ctx, 'theme:frost'), 40, r * 4, 0.6);
    audio.play('freeze', { position: ctx.at });
    feel(ctx, ctx.at, 0.2, 0.1, r);
    reactGround(ctx, ctx.at, 'frost', r);
    for (const { target } of targets.inRadius(ctx.at, r, null)) {
      targets.apply(target, {
        castId: ctx.cast.castId, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: ctx.cast.casterId,
        damage: sc(p.damage, ctx), knockback: new THREE.Vector3(), slowSeconds: p.slow, point: ctx.at.clone(),
      });
    }
  },
});

// ───────────────────────────── fulmine ─────────────────────────────
export const beam = definePrimitive({
  type: 'beam',
  schema: z.object({
    type: z.literal('beam'),
    range: z.number().default(80),
    force: scalar.default(12),
    radius: z.number().default(1.6),
    damage: scalar.default(10),
    knockback: z.number().default(5),
    branches: z.number().int().default(2),
    /** tolleranza attorno al bersaglio (m) */
    hitRadius: z.number().default(0.3),
    color: z.string().default('theme:lightning'),
  }),
  spawn(p, ctx) {
    const { physics, pieces, vfx, audio, targets, player } = svc(ctx);
    const o = ctx.cast.origin;
    const d = ctx.cast.dir;
    const exclude = ctx.cast.isLocal ? (player.character?.body ?? null) : null;
    const hit = physics.raycast(o, d, p.range, exclude);
    let end = hit ? new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z) : o.clone().addScaledVector(d, p.range);
    const t = targets.segmentHit(o, end, p.hitRadius, ctx.cast.casterId);
    const color = themeColor(ctx, p.color);
    if (t) {
      end = t.center(new THREE.Vector3());
      const blocked = !t.warded() && !!t.shieldBlocks?.(d);
      if (blocked) end.addScaledVector(d, -0.5);
      if (t.warded() || blocked) {
        vfx.burst('ward-hit', end);
        audio.play('ward', { position: end });
        if (blocked) {
          targets.applyBlocked(t, {
            castId: ctx.cast.castId, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: ctx.cast.casterId, damage: sc(p.damage, ctx),
            knockback: d.clone().multiplyScalar(p.knockback * 0.3), slowSeconds: 0, point: end.clone(),
          }, false);
        }
      } else {
        targets.apply(t, {
          castId: ctx.cast.castId, spellId: ctx.cast.spellId, charge: ctx.cast.charge, casterId: ctx.cast.casterId, damage: sc(p.damage, ctx),
          knockback: d.clone().multiplyScalar(p.knockback), slowSeconds: 0, point: end.clone(),
        });
      }
    } else {
      pieces.explode(end, p.radius, sc(p.force, ctx), 0.3, 0.25);
    }
    vfx.bolt(o, end, color, p.branches);
    vfx.burst('lightning-burst', end);
    vfx.flashLight(end, color, 80, 14, 0.25);
    audio.play('crack', { position: end });
    feel(ctx, end, 0.25, 0.3, 2);
    if (!t) reactGround(ctx, end, 'lightning', 1);
  },
});

// ───────────────────────────── scudo ─────────────────────────────
export const ward = definePrimitive({
  type: 'ward',
  schema: z.object({ type: z.literal('ward'), radius: z.number().default(1.3), duration: scalar.default(3) }),
  spawn(p, ctx) {
    const { vfx, audio, spells } = svc(ctx);
    const bubble = vfx.bubble(themeColor(ctx, 'theme:arcane'), p.radius, 0.22);
    const max = Math.min(sc(p.duration, ctx), ctx.cast.maxDuration);
    spells.setWard(ctx.cast.casterId, true);
    audio.play('ward', { position: ctx.cast.origin });
    let t = 0;
    const c = new THREE.Vector3();
    return {
      update(dt) {
        t += dt;
        if (!ctx.cast.held || t > max) return false;
        bubble.setPosition(ctx.casterCenter(c));
        bubble.setScale(p.radius * (1 + Math.sin(t * 12) * 0.03) * Math.min(1, t * 8));
        return true;
      },
      dispose: () => {
        spells.setWard(ctx.cast.casterId, false);
        bubble.dispose();
      },
    };
  },
});

// ───────────────────────────── terreno: bruciatura e ricrescita ─────────────────────────────
export const scorch = definePrimitive({
  type: 'scorch',
  schema: z.object({ type: z.literal('scorch'), radius: scalar, amount: z.number().default(0.8) }),
  spawn(p, ctx) {
    const { world } = svc(ctx);
    world.burnGround(ctx.at.x, ctx.at.z, sc(p.radius, ctx), p.amount);
  },
});

export const regrow = definePrimitive({
  type: 'regrow',
  schema: z.object({ type: z.literal('regrow'), radius: scalar, flowers: z.number().int().default(60), tree: z.boolean().default(true) }),
  spawn(p, ctx) {
    const { world, vfx, audio } = svc(ctx);
    const r = sc(p.radius, ctx);
    const at = ctx.at;
    world.regrow(at.x, at.z, r, Math.round(p.flowers * (0.5 + ctx.cast.charge)), p.tree && ctx.cast.charge > 0.5);
    vfx.burst('nature-burst', at, { count: 1 + ctx.cast.charge });
    vfx.burst('leaves', at);
    vfx.flashLight(at.clone().setY(at.y + 1), themeColor(ctx, 'theme:nature'), 25, r * 3, 0.8);
    audio.play('grow', { position: at });
  },
});

// ───────────────────────────── tempo ─────────────────────────────
export const rewind = definePrimitive({
  type: 'rewind',
  schema: z.object({ type: z.literal('rewind'), desaturate: z.number().default(0.7) }),
  spawn(p, ctx) {
    const { rewind: rw, render, audio, vfx } = svc(ctx);
    if (!rw.start()) return;
    audio.play('rewind');
    let t = 0;
    return {
      update(dt) {
        t += dt;
        render.setDesaturate(Math.min(1, t * 4) * p.desaturate);
        if (Math.random() < 0.3) vfx.burst('cast-flash', ctx.cast.origin);
        return ctx.cast.held && rw.rewinding && t < ctx.cast.maxDuration;
      },
      dispose: () => {
        rw.stop();
        render.setDesaturate(0);
      },
    };
  },
});

// ───────────────────────────── effetti puramente estetici ─────────────────────────────
export const fx = definePrimitive({
  type: 'fx',
  schema: z.object({ type: z.literal('fx'), vfx: z.string().optional(), sound: sound.optional(), shake: z.number().default(0), flash: z.number().default(0) }),
  spawn(p, ctx) {
    const { vfx, audio } = svc(ctx);
    if (p.vfx) vfx.burst(p.vfx, ctx.at, { dir: ctx.cast.dir });
    if (p.sound) audio.play(p.sound as SoundId, { position: ctx.at });
    if (p.shake || p.flash) feel(ctx, ctx.at, p.shake, p.flash, 2);
  },
});

export const ALL_PRIMITIVES = [projectile, explosion, forceField, freeze, beam, ward, scorch, regrow, rewind, fx];
