// Primitive delle tecniche (magie del grimorio esteso): Soglia, contraccolpo, Scambio, Chiodi risonanti.
// Come le altre primitive: dati in content/spells, qui solo il comportamento. Registrate accanto ad ALL_PRIMITIVES (ARCANA_PRIMITIVES).
//
// Regola del duello: ogni client simula tutti i lanci; ciò che tocca un bersaglio lo applica solo chi è
// autorevole su quel bersaglio (la vittima). Il mago che lancia muove solo sé stesso.
import * as THREE from 'three';
import { z } from 'zod';
import { effectSpecSchema, evalScalar, scalar, type EffectSpec, type Scalar } from '../../sdk';
import { S } from '../../game/context';
import { definePrimitive, type EffectContext } from './types';
import { forEachLiveProjectile } from './primitives';

const children = z.array(effectSpecSchema).default([]);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

const sc = (v: Scalar, ctx: EffectContext, elapsed = 0): number => evalScalar(v, { charge: ctx.cast.charge, elapsed });
const colorOf = (ctx: EffectContext, c: string | undefined): string => (c && c.startsWith('#') ? c : ctx.cast.color);

/** Altezza del centro del corpo sopra i piedi (come PlayerController.center). */
const CENTER_UP = 0.9;

// ───────────────────────────── Soglia ─────────────────────────────

/**
 * Quanto resta della velocità dopo `dt` secondi dentro la Soglia: più vicino al mago, più frena.
 * Pura (si testa da sola): `depth` 0 = sul bordo, 1 = al centro.
 */
export function thresholdDamping(depth: number, strength: number, dt: number): number {
  const d = Math.max(0, Math.min(1, depth));
  return Math.exp(-strength * (1 + 3 * d) * dt);
}
/** sotto questa velocità (m/s) un proiettile nella Soglia si spegne */
export const THRESHOLD_STOP_SPEED = 1.2;

/** Campo attorno al mago: i proiettili altrui rallentano fino a fermarsi e si spengono prima di toccarlo. */
export const stillField = definePrimitive({
  type: 'stillField',
  schema: z.object({
    type: z.literal('stillField'),
    radius: scalar.default(4.5),
    duration: scalar.default(3),
    /** frenata (1/s) al bordo; al centro è quattro volte tanto */
    strength: z.number().positive().default(5),
    color: z.string().optional(),
  }),
  spawn(p, ctx) {
    const { vfx, audio } = svcs(ctx);
    const color = colorOf(ctx, p.color);
    const center = ctx.casterCenter(new THREE.Vector3());
    const shell = vfx.orb(color, sc(p.radius, ctx), 0.6);
    shell.setOpacity(0.12);
    shell.setPosition(center);
    audio.play('ward', { position: center, volume: 0.7, pitch: 0.7 });
    vfx.shockwave(center, sc(p.radius, ctx), color, 0.4);
    const duration = sc(p.duration, ctx);
    let elapsed = 0;
    return {
      update(dt) {
        elapsed += dt;
        if (elapsed >= duration) {
          shell.dispose();
          return false;
        }
        ctx.casterCenter(center);
        shell.setPosition(center);
        const r = sc(p.radius, ctx, elapsed);
        shell.setOpacity(0.1 + 0.06 * Math.sin(elapsed * 9));
        forEachLiveProjectile((lp) => {
          if (lp.owner === ctx.cast.casterId || lp.fizzle) return;
          const d = lp.pos.distanceTo(center);
          if (d > r) return;
          lp.vel.multiplyScalar(thresholdDamping(1 - d / r, p.strength, dt));
          if (lp.vel.length() < THRESHOLD_STOP_SPEED) lp.fizzle = true;
        });
        return true;
      },
      dispose: () => shell.dispose(),
    };
  },
});

// ───────────────────────────── contraccolpo ─────────────────────────────

/** Il prezzo di una tecnica: chi lancia perde un po' di vita (Parola Vincolante). */
export const recoil = definePrimitive({
  type: 'recoil',
  schema: z.object({ type: z.literal('recoil'), damage: scalar }),
  spawn(p, ctx) {
    const targets = ctx.game.services.get(S.targets);
    const me = targets.get(ctx.cast.casterId);
    // solo chi è autorevole su di sé (il client del mago) applica il prezzo
    if (!me?.authoritative) return;
    targets.apply(me, {
      castId: `${ctx.cast.castId}:recoil`, spellId: 'recoil', casterId: ctx.cast.casterId, charge: ctx.cast.charge,
      damage: sc(p.damage, ctx), knockback: new THREE.Vector3(), slowSeconds: 0, point: me.center(new THREE.Vector3()),
    });
  },
});

// ───────────────────────────── Scambio ─────────────────────────────

/** Scambia di posto il mago con il primo bersaglio sulla linea di mira. */
export const swap = definePrimitive({
  type: 'swap',
  schema: z.object({
    type: z.literal('swap'),
    range: z.number().positive().default(40),
    hitRadius: z.number().positive().default(0.6),
    color: z.string().optional(),
  }),
  spawn(p, ctx) {
    const { vfx, audio, targets, player } = svcs(ctx);
    const color = colorOf(ctx, p.color);
    const from = ctx.casterCenter(new THREE.Vector3());
    const end = tmp.copy(ctx.cast.origin).addScaledVector(ctx.cast.dir, p.range);
    const t = targets.segmentHit(ctx.cast.origin, end, p.hitRadius, ctx.cast.casterId);
    if (!t || t.warded()) {
      // a vuoto: solo un battito, nessuno si muove
      vfx.burst('cast-flash', ctx.cast.origin, { color });
      audio.play('magic', { position: ctx.cast.origin, volume: 0.5, pitch: 0.8 });
      return;
    }
    const there = t.center(new THREE.Vector3());
    // ognuno muove solo ciò su cui è autorevole: la vittima sé stessa, il mago sé stesso
    if (t.authoritative && t.teleport) t.teleport(from);
    if (ctx.cast.isLocal && player.spawned) player.warpTo(tmp2.copy(there).setY(there.y - CENTER_UP));
    for (const at of [from, there]) {
      vfx.burst('cast-flash', at, { color });
      vfx.shockwave(at, 1.6, color, 0.3);
    }
    vfx.bolt(from, there, color, 0);
    audio.play('magic', { position: there, volume: 0.9 });
    ctx.game.events.emit('spell.impact', { spellId: ctx.cast.spellId, point: [there.x, there.y, there.z], radius: 1 });
  },
});

// ───────────────────────────── Chiodi risonanti ─────────────────────────────

interface Nail {
  pos: THREE.Vector3;
  orb: { setPosition(p: THREE.Vector3): void; setScale(s: number): void; dispose(): void };
  age: number;
  ttl: number;
}
/** chiodi piantati per mago (ogni client li tiene per tutti i maghi: i lanci sono replicati) */
const planted = new Map<string, Nail[]>();

/** Chiodi piantati da questo mago (per l'HUD e i test). */
export const nailCount = (casterId: string): number => planted.get(casterId)?.length ?? 0;

/** Toglie tutti i chiodi (cambio di modalità, fine partita). */
export function clearNails(): void {
  for (const list of planted.values()) for (const n of list) n.orb.dispose();
  planted.clear();
}

/**
 * Chiodo: se il mago ha chiodi piantati, li fa risuonare tutti (`onDetonate` su ognuno);
 * altrimenti lancia `fire` (di solito un proiettile che all'impatto pianta un chiodo con `nailPlant`).
 */
export const nail = definePrimitive({
  type: 'nail',
  childKeys: ['fire', 'onDetonate'],
  schema: z.object({ type: z.literal('nail'), fire: children, onDetonate: children }),
  spawn(p, ctx) {
    const list = planted.get(ctx.cast.casterId);
    if (list && list.length > 0) {
      planted.delete(ctx.cast.casterId);
      for (const n of list) {
        n.orb.dispose();
        ctx.spawn(p.onDetonate as EffectSpec[], n.pos);
      }
      return;
    }
    ctx.spawn(p.fire as EffectSpec[], ctx.cast.origin);
  },
});

/** Pianta un chiodo dove avviene l'effetto (al massimo `max` per mago: il più vecchio sparisce). */
export const nailPlant = definePrimitive({
  type: 'nailPlant',
  schema: z.object({
    type: z.literal('nailPlant'),
    max: z.number().int().min(1).max(6).default(3),
    ttl: z.number().positive().default(12),
    color: z.string().optional(),
  }),
  spawn(p, ctx) {
    const { vfx, audio } = svcs(ctx);
    const color = colorOf(ctx, p.color);
    const list = planted.get(ctx.cast.casterId) ?? [];
    while (list.length >= p.max) list.shift()!.orb.dispose();
    const pos = ctx.at.clone();
    const orb = vfx.orb(color, 0.12, 1.6);
    orb.setPosition(pos);
    const n: Nail = { pos, orb, age: 0, ttl: p.ttl };
    list.push(n);
    planted.set(ctx.cast.casterId, list);
    vfx.burst('sparks', pos, { color });
    audio.play('crack', { position: pos, volume: 0.4, pitch: 1.5 });
    return {
      update(dt) {
        if (!list.includes(n) || planted.get(ctx.cast.casterId) !== list) return false;
        n.age += dt;
        n.orb.setScale(1 + 0.25 * Math.sin(n.age * 6));
        if (n.age >= n.ttl) {
          list.splice(list.indexOf(n), 1);
          n.orb.dispose();
          return false;
        }
        return true;
      },
    };
  },
});

function svcs(ctx: EffectContext) {
  const s = ctx.game.services;
  return { vfx: s.get(S.vfx), audio: s.get(S.audio), targets: s.get(S.targets), player: s.get(S.player) };
}

export const ARCANA_PRIMITIVES = [stillField, recoil, swap, nail, nailPlant];
