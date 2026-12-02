// Strutture di base. Per aggiungerne una: scrivi un defineBuilder e aggiungilo a BUILDERS.
import type { PieceDesc } from '../../destruction/pieces';
import { defineBuilder, eulerQuat, GAP, num, straightWall, yawQuat, type StructureBuilder } from './common';
import { COUNTRYSIDE_BUILDERS } from './countryside';
import { CITY_BUILDERS } from './city';

export const cottage = defineBuilder({
  id: 'cottage',
  footprint: (p) => Math.hypot(num(p, 'width', 7), num(p, 'depth', 5)) / 2 + 2,
  build(p, rng) {
    const W = num(p, 'width', 7);
    const D = num(p, 'depth', 5);
    const courses = Math.round(num(p, 'courses', 8));
    const brick: [number, number, number] = [0.7, 0.35, 0.35];
    const [, bh, bd] = brick;
    const hW = W / 2;
    const hD = D / 2;
    const top = courses * bh;
    const out: PieceDesc[] = [];
    const lintelCourse = Math.min(courses - 1, 6);
    const win = (x0: number) => (u: number, c: number) =>
      (c >= 3 && c < lintelCourse && Math.abs(u - x0) < 0.5) || (c === lintelCourse && Math.abs(u - x0) < 0.75);

    // facciata con porta
    out.push(
      ...straightWall({
        cx: 0, cz: hD - bd / 2, y0: 0, length: W, courses, brick, rng,
        hole: (u, c) => (c < lintelCourse && Math.abs(u) < 0.6) || (c === lintelCourse && Math.abs(u) < 0.9),
      }),
      { kind: 'wood', size: [1.8 - GAP, bh - GAP, bd + 0.02], pos: [0, lintelCourse * bh + bh / 2, hD - bd / 2] },
    );
    // retro con due finestre
    out.push(
      ...straightWall({ cx: 0, cz: -hD + bd / 2, y0: 0, length: W, courses, brick, rng, hole: (u, c) => win(1.6)(u, c) || win(-1.6)(u, c) }),
      { kind: 'wood', size: [1.5 - GAP, bh - GAP, bd + 0.02], pos: [1.6, lintelCourse * bh + bh / 2, -hD + bd / 2] },
      { kind: 'wood', size: [1.5 - GAP, bh - GAP, bd + 0.02], pos: [-1.6, lintelCourse * bh + bh / 2, -hD + bd / 2] },
    );
    // fianchi con finestra
    for (const s of [-1, 1]) {
      out.push(
        ...straightWall({ cx: s * (hW - bd / 2), cz: 0, y0: 0, length: D - 2 * bd, courses, brick, rng, alongZ: true, hole: win(0) }),
        { kind: 'wood', size: [bd + 0.02, bh - GAP, 1.5 - GAP], pos: [s * (hW - bd / 2), lintelCourse * bh + bh / 2, 0] },
      );
    }

    // timpani a gradoni sui fianchi
    const tanA = Math.tan((28 * Math.PI) / 180);
    const K = Math.max(1, Math.floor((hD * tanA) / bh));
    for (let k = 0; k < K; k++) {
      const half = hD - ((k + 1) * bh) / tanA;
      if (half < 0.3) break;
      for (const s of [-1, 1]) {
        out.push(...straightWall({ cx: s * (hW - bd / 2), cz: 0, y0: top + k * bh, length: half * 2, courses: 1, brick, rng, alongZ: true, offsetOdd: false }));
      }
    }
    const ridgeY = top + K * bh;
    const len = W + 0.7;
    // colmo, arcarecci di gronda e intermedi
    out.push({ kind: 'wood', size: [len, 0.25, 0.25], pos: [0, ridgeY + 0.125, 0] });
    for (const s of [-1, 1]) {
      out.push({ kind: 'wood', size: [len, 0.25, 0.3], pos: [0, top + 0.125, s * (hD - bd / 2)] });
      for (let k = 0; k < K - 1; k++) {
        const wk = hD - ((k + 1) * bh) / tanA;
        out.push({ kind: 'wood', size: [len, 0.2, 0.22], pos: [0, top + (k + 1) * bh + 0.1, s * (wk - 0.13)] });
      }
    }
    // tegole sulle due falde
    const eaveZ = hD - bd / 2;
    const eaveY = top + 0.25;
    const ridgeTop = ridgeY + 0.25;
    const S = Math.atan2(ridgeTop - eaveY, eaveZ);
    const slopeLen = (eaveZ + 0.35) / Math.cos(S);
    const tile = { w: 0.62, t: 0.07, l: 0.48 };
    const rows = Math.ceil(slopeLen / (tile.l - 0.03));
    const cols = Math.round(len / tile.w);
    const roofVariants = 3;
    for (const s of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        const d = (r + 0.5) * (tile.l - 0.03);
        const z = s * d * Math.cos(S);
        const y = ridgeTop - d * Math.sin(S) + tile.t / 2 / Math.cos(S) + r * 0.004;
        for (let c = 0; c < cols; c++) {
          const x = -len / 2 + (c + 0.5) * (len / cols) + (r % 2 ? 0.08 : -0.08);
          out.push({
            kind: 'roof',
            size: [len / cols - 0.02, tile.t, tile.l],
            pos: [x, y, z],
            quat: eulerQuat(s * S, 0, 0),
            variant: rng.int(0, roofVariants - 1),
          });
        }
      }
    }
    return out;
  },
});

function ring(out: PieceDesc[], opts: { R: number; y0: number; courses: number; bh: number; bd: number; hole?: (theta: number, c: number) => boolean; crenel?: boolean; rng: { int(a: number, b: number): number } }): void {
  const ri = opts.R - opts.bd / 2;
  const n = Math.max(6, Math.floor((2 * Math.PI * opts.R) / 0.75));
  const step = (2 * Math.PI) / n;
  const len = 2 * ri * Math.tan(step / 2) - GAP * 2;
  const total = opts.courses + (opts.crenel ? 1 : 0);
  for (let c = 0; c < total; c++) {
    const isCrenel = opts.crenel && c === opts.courses;
    for (let k = 0; k < n; k++) {
      if (isCrenel && k % 2) continue;
      const th = k * step + (c % 2 ? step / 2 : 0);
      if (opts.hole?.(th, c)) continue;
      out.push({
        kind: 'brick',
        size: [len, opts.bh - GAP, opts.bd],
        pos: [Math.sin(th) * opts.R, opts.y0 + c * opts.bh + opts.bh / 2, Math.cos(th) * opts.R],
        quat: yawQuat(th),
        variant: opts.rng.int(0, 2),
      });
    }
  }
}

const angleNear = (th: number, target: number, w: number) => {
  const d = Math.atan2(Math.sin(th - target), Math.cos(th - target));
  return Math.abs(d) < w;
};

export const tower = defineBuilder({
  id: 'tower',
  footprint: (p) => num(p, 'radius', 2.4) + 2.5,
  build(p, rng) {
    const out: PieceDesc[] = [];
    const courses = Math.round(num(p, 'courses', 16));
    ring(out, {
      R: num(p, 'radius', 2.4), y0: 0, courses, bh: 0.42, bd: 0.5, crenel: true, rng,
      hole: (th, c) => (c < 5 && angleNear(th, 0, 0.32)) || ((c === 9 || c === 10) && angleNear(th, Math.PI, 0.12)),
    });
    return out;
  },
});

export const castle = defineBuilder({
  id: 'castle',
  footprint: (p) => num(p, 'length', 12) / 2 + 5,
  build(p, rng) {
    const L = num(p, 'length', 12);
    const R = 2.4;
    const out: PieceDesc[] = [];
    for (const s of [-1, 1]) {
      const t = tower.build({ courses: 16, radius: R }, rng);
      for (const piece of t) piece.pos = [piece.pos[0] + (s * L) / 2, piece.pos[1], piece.pos[2]];
      out.push(...t);
    }
    out.push(
      ...straightWall({
        cx: 0, cz: 0, y0: 0, length: L - 2 * R + 0.2, courses: 11, brick: [0.8, 0.42, 0.6], rng, crenel: true,
        hole: (u, c) => c < 6 && Math.abs(u) < 0.9,
      }),
      { kind: 'wood', size: [2.4, 0.42 - GAP, 0.64], pos: [0, 6 * 0.42 + 0.21, 0] },
    );
    return out;
  },
});

export const stoneCircle = defineBuilder({
  id: 'stone-circle',
  footprint: (p) => num(p, 'radius', 7) + 3,
  build(p) {
    const R = num(p, 'radius', 7);
    const N = Math.round(num(p, 'count', 10));
    const h = 3.2;
    const out: PieceDesc[] = [];
    const step = (2 * Math.PI) / N;
    for (let i = 0; i < N; i++) {
      const th = i * step;
      out.push({ kind: 'stone', size: [1.1, h, 0.7], pos: [Math.sin(th) * R, h / 2, Math.cos(th) * R], quat: yawQuat(th), variant: i % 3 });
    }
    for (let i = 0; i < N; i += 2) {
      const mid = (i + 0.5) * step;
      const chord = 2 * R * Math.sin(step / 2);
      const r = R * Math.cos(step / 2);
      out.push({ kind: 'stone', size: [chord + 1.0, 0.5, 0.75], pos: [Math.sin(mid) * r, h + 0.25 + GAP, Math.cos(mid) * r], quat: yawQuat(mid), variant: 1 });
    }
    return out;
  },
});

export const arena = defineBuilder({
  id: 'arena',
  footprint: () => 14,
  build(_p, rng) {
    const out: PieceDesc[] = [];
    const N = 8;
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2 + Math.PI / N;
      const x = Math.sin(th) * 11;
      const z = Math.cos(th) * 11;
      for (let l = 0; l < 4; l++) {
        out.push({ kind: 'stone', size: [1.2 - l * 0.08, 0.9 - GAP, 1.2 - l * 0.08], pos: [x, l * 0.9 + 0.45, z], quat: yawQuat(th + l * 0.15), variant: rng.int(0, 2) });
      }
    }
    // coperture basse tra i due maghi
    for (const [cx, cz, along] of [[-5, -4, false], [5, 4, false], [-5, 4, false], [5, -4, false]] as const) {
      out.push(...straightWall({ cx, cz, y0: 0, length: 3.2, courses: 4, brick: [0.8, 0.4, 0.5], rng, alongZ: along }));
    }
    out.push(...straightWall({ cx: 0, cz: 0, y0: 0, length: 2.4, courses: 3, brick: [0.8, 0.4, 0.5], rng, alongZ: true }));
    return out;
  },
});

export const BUILDERS: StructureBuilder[] = [cottage, tower, castle, stoneCircle, arena, ...COUNTRYSIDE_BUILDERS, ...CITY_BUILDERS];
