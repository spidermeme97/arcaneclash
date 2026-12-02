// Strutture: nessun pezzo ne compenetra un altro all'inizio (altrimenti al primo colpo la fisica le fa
// "esplodere"), e ogni struttura sta nella sua impronta (lo spazio spianato e libero da alberi).
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/kernel/rng';
import { BUILDERS } from '../src/systems/worldgen/builders/structures';
import { COUNTRYSIDE_BUILDERS } from '../src/systems/worldgen/builders/countryside';
import { CITY_BUILDERS } from '../src/systems/worldgen/builders/city';

/**
 * Le strutture originali (cottage, castello) hanno architravi e giunzioni torre-muro che si toccano
 * di qualche decimetro e funzionano: il controllo vale per quelle nuove. Tolleranza: quanto le tegole
 * del cottage entrano nel colmo (6,5 cm; con falde più ripide qualcosa in più).
 */
const CHECKED = [...COUNTRYSIDE_BUILDERS, ...CITY_BUILDERS];
const TOLERANCE = 0.08;
import type { PieceDesc } from '../src/systems/destruction/pieces';

type V = [number, number, number];
type Q = [number, number, number, number];

function rotate(q: Q, v: V): V {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy;
  const iy = w * vy + z * vx - x * vz;
  const iz = w * vz + x * vy - y * vx;
  const iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

interface Box { c: V; ax: [V, V, V]; h: V; min: V; max: V; q: Q; kind: string }
function toBox(p: PieceDesc): Box {
  const q = p.quat ?? [0, 0, 0, 1];
  const ax: [V, V, V] = [rotate(q, [1, 0, 0]), rotate(q, [0, 1, 0]), rotate(q, [0, 0, 1])];
  const h: V = [p.size[0] / 2, p.size[1] / 2, p.size[2] / 2];
  const ext = [0, 1, 2].map((k) => Math.abs(ax[0][k]!) * h[0] + Math.abs(ax[1][k]!) * h[1] + Math.abs(ax[2][k]!) * h[2]);
  return { c: p.pos, ax, h, q, kind: p.kind, min: [p.pos[0] - ext[0]!, p.pos[1] - ext[1]!, p.pos[2] - ext[2]!], max: [p.pos[0] + ext[0]!, p.pos[1] + ext[1]!, p.pos[2] + ext[2]!] };
}

/** Compenetrazione minima tra due scatole orientate (asse separatore), 0 se separate. */
function penetration(a: Box, b: Box): number {
  const T: V = [b.c[0] - a.c[0], b.c[1] - a.c[1], b.c[2] - a.c[2]];
  const axes: V[] = [...a.ax, ...b.ax];
  for (const u of a.ax) for (const v of b.ax) {
    const c = cross(u, v);
    const l = Math.hypot(...c);
    if (l > 1e-6) axes.push([c[0] / l, c[1] / l, c[2] / l]);
  }
  let best = Infinity;
  for (const L of axes) {
    const ra = a.h[0] * Math.abs(dot(a.ax[0], L)) + a.h[1] * Math.abs(dot(a.ax[1], L)) + a.h[2] * Math.abs(dot(a.ax[2], L));
    const rb = b.h[0] * Math.abs(dot(b.ax[0], L)) + b.h[1] * Math.abs(dot(b.ax[1], L)) + b.h[2] * Math.abs(dot(b.ax[2], L));
    const o = ra + rb - Math.abs(dot(T, L));
    if (o <= 0) return 0;
    best = Math.min(best, o);
  }
  return best;
}

const sameQuat = (a: Q, b: Q) => a.every((v, i) => Math.abs(v - b[i]!) < 1e-6);

describe('strutture nuove: pezzi che non si compenetrano', () => {
  it.each(CHECKED.map((b) => [b.id, b] as const))('%s', (_id, b) => {
    const boxes = b.build({}, new Rng(7)).map(toBox);
    const bad: string[] = [];
    for (let i = 0; i < boxes.length; i++) {
      const A = boxes[i]!;
      for (let j = i + 1; j < boxes.length; j++) {
        const B = boxes[j]!;
        if (A.max[0] < B.min[0] || B.max[0] < A.min[0] || A.max[1] < B.min[1] || B.max[1] < A.min[1] || A.max[2] < B.min[2] || B.max[2] < A.min[2]) continue;
        // tegole (e vetri del tetto) della stessa falda si sovrappongono apposta, come le vere tegole
        if (A.kind === B.kind && sameQuat(A.q, B.q) && !sameQuat(A.q, [0, 0, 0, 1])) continue;
        const p = penetration(A, B);
        if (p > TOLERANCE) bad.push(`#${i} ${A.kind} [${A.c.map((v) => v.toFixed(2))}] × #${j} ${B.kind} [${B.c.map((v) => v.toFixed(2))}]: ${p.toFixed(3)} m`);
      }
    }
    expect(bad.slice(0, 8), `${bad.length} compenetrazioni`).toEqual([]);
  });
});

describe('strutture: dentro la propria impronta', () => {
  it.each(BUILDERS.map((b) => [b.id, b] as const))('%s', (_id, b) => {
    const R = b.footprint({});
    for (const box of b.build({}, new Rng(7)).map(toBox)) {
      for (const x of [box.min[0], box.max[0]]) for (const z of [box.min[2], box.max[2]]) expect(Math.hypot(x, z)).toBeLessThan(R + 0.5);
    }
  });
});
