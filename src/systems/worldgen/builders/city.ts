// Strutture della città (stile fantasy): palazzi a piani, torre dell'orologio, fontana con statua,
// bancarelle, lampioni, colonnato, acquedotto ad archi. Funzioni pure (parametri + seed → pezzi).
import type { PieceDesc } from '../../destruction/pieces';
import { defineBuilder, eulerQuat, GAP, num, pitchedRoof, straightWall, wallBays, yawQuat } from './common';

/**
 * Palazzo a più piani: pareti di intonaco a campate con finestre di vetro, un solaio di assi sopra ogni
 * piano (che appoggia sui muri: colpito, il palazzo crolla piano per piano), balconi e tetto a due falde.
 */
export const townhouse = defineBuilder({
  id: 'townhouse',
  footprint: (p) => Math.hypot(num(p, 'width', 6.4), num(p, 'depth', 5)) / 2 + 2,
  build(p, rng) {
    const W = num(p, 'width', 6.4);
    const D = num(p, 'depth', 5);
    const floors = Math.max(1, Math.round(num(p, 'floors', 3)));
    const t = 0.3;
    const wallH = 2.5;
    const slabH = 0.22;
    const hW = W / 2;
    const hD = D / 2;
    const out: PieceDesc[] = [];
    const frontWin = Math.max(1, Math.round(W / 2.2));
    const sideWin = Math.max(1, Math.round(D / 2.6));
    // un intonaco per casa: la variazione la danno lo shader e le altre case
    const variant = rng.int(0, 3);
    for (let f = 0; f < floors; f++) {
      const y0 = f * (wallH + slabH);
      // facciata: al piano terra la campata centrale è la porta (servono finestre dispari)
      const fw = f === 0 && frontWin % 2 === 0 ? frontWin + 1 : frontWin;
      // blocchi alti (3 per piano): abbastanza pezzi per crollare bene, non troppi per la fisica
      const blockH = 0.85;
      wallBays(out, { cx: 0, cz: hD - t / 2, y0, length: W, height: wallH, thick: t, windows: fw, door: f === 0, rng, blockH, variant });
      wallBays(out, { cx: 0, cz: -hD + t / 2, y0, length: W, height: wallH, thick: t, windows: frontWin, rng, blockH, variant });
      for (const s of [-1, 1]) {
        wallBays(out, { cx: s * (hW - t / 2), cz: 0, y0, length: D - 2 * t - GAP * 2, height: wallH, thick: t, windows: sideWin, alongZ: true, rng, blockH, variant });
      }
      // solaio di assi dal davanti al retro, appoggiate sui muri. Sotto i piani alti le assi centrali
      // sporgono sul davanti e fanno il balcone (il peso resta sui muri: sta su da solo)
      const planks = Math.max(3, Math.round(W / 0.6));
      const pw = W / planks;
      const slabY = y0 + wallH + slabH / 2 + GAP;
      const balcony = f < floors - 1;
      for (let i = 0; i < planks; i++) {
        const x = -hW + pw * (i + 0.5);
        const out1 = balcony && Math.abs(x) < 1.15 ? 0.9 : 0;
        out.push({ kind: 'wood', size: [pw - GAP, slabH - GAP, D + out1], pos: [x, slabY, out1 / 2], variant: rng.int(0, 2) });
      }
      if (balcony) {
        const by = slabY + slabH / 2;
        out.push({ kind: 'plaster', size: [2.2, 0.45, 0.2], pos: [0, by + 0.225 + GAP, hD + 0.78], variant });
      }
    }
    const top = floors * (wallH + slabH) + GAP;
    pitchedRoof(out, { W: W - 0.1, D, top, rng, bh: 0.42, bd: t, wallKind: 'plaster', wallVariant: variant, pitchDeg: 30, tile: { w: 0.95, t: 0.08, l: 0.75 } });
    return out;
  },
});

/** Torre dell'orologio: torre quadrata di pietra, quadrante sulla facciata, cella campanaria e guglia. */
export const clockTower = defineBuilder({
  id: 'clock-tower',
  footprint: (p) => num(p, 'side', 4.2) / 2 + 3,
  build(p, rng) {
    const S = num(p, 'side', 4.2);
    const courses = Math.round(num(p, 'courses', 30));
    const brick: [number, number, number] = [0.8, 0.42, 0.5];
    const [, bh, bd] = brick;
    const h = S / 2;
    const out: PieceDesc[] = [];
    // aperture con architrave di legno: alla riga dell'architrave mancano anche le pietre ai lati del vuoto
    const bTop = courses - 2;
    const belfry = (u: number, c: number) => (c >= courses - 6 && c < bTop && Math.abs(u) < 0.75) || (c === bTop && Math.abs(u) < 1.1);
    const door = (u: number, c: number) => (c < 6 && Math.abs(u) < 0.7) || (c === 6 && Math.abs(u) < 1.1);
    out.push(...straightWall({ cx: 0, cz: h - bd / 2, y0: 0, length: S, courses, brick, kind: 'stone', rng, hole: (u, c) => door(u, c) || belfry(u, c) }));
    out.push(...straightWall({ cx: 0, cz: -h + bd / 2, y0: 0, length: S, courses, brick, kind: 'stone', rng, hole: belfry }));
    for (const s of [-1, 1]) {
      out.push(...straightWall({ cx: s * (h - bd / 2), cz: 0, y0: 0, length: S - 2 * bd, courses, brick, kind: 'stone', rng, alongZ: true, hole: belfry }));
    }
    // architrave lungo quanto il vuoto della sua riga (righe pari: pietre non sfalsate)
    const gapOf = (len: number) => {
      const n = Math.max(1, Math.round(len / brick[0]));
      const L = len / n;
      let edge = len / 2;
      for (let k = 0; k < n; k++) {
        const u = -len / 2 + (k + 0.5) * L;
        if (Math.abs(u) >= 1.1) edge = Math.min(edge, Math.abs(u) - L / 2);
      }
      return 2 * edge - GAP * 2;
    };
    const lintel = (c: number, x: number, z: number, len: number, alongZ: boolean) =>
      out.push({ kind: 'wood', size: alongZ ? [bd, bh - GAP, gapOf(len)] : [gapOf(len), bh - GAP, bd], pos: [x, c * bh + bh / 2, z] });
    lintel(6, 0, h - bd / 2, S, false);
    lintel(bTop, 0, h - bd / 2, S, false);
    lintel(bTop, 0, -h + bd / 2, S, false);
    for (const s of [-1, 1]) lintel(bTop, s * (h - bd / 2), 0, S - 2 * bd, true);
    // quadrante: disco chiaro (a gradini) sulla facciata, con due lancette
    const cy = (courses - 10) * bh;
    const fz = h + 0.04 + GAP;
    out.push({ kind: 'plaster', size: [1.9, 1.3, 0.08], pos: [0, cy, fz], variant: 3 });
    out.push({ kind: 'plaster', size: [1.3, 1.9, 0.08], pos: [0, cy, fz + 0.08 + GAP], variant: 3 });
    out.push({ kind: 'wood', size: [0.08, 0.75, 0.04], pos: [0, cy + 0.3, fz + 0.16 + GAP * 2], variant: 0 });
    out.push({ kind: 'wood', size: [0.55, 0.08, 0.04], pos: [0.22, cy, fz + 0.2 + GAP * 3], variant: 0 });
    // tetto a piramide: lastre di tegole sempre più piccole, poi la guglia
    const top = courses * bh;
    let y = top;
    for (let l = 0; l < 7; l++) {
      const s = S + 0.5 - l * 0.7;
      if (s < 0.4) break;
      out.push({ kind: 'roof', size: [s, 0.4 - GAP, s], pos: [0, y + 0.2, 0], variant: rng.int(0, 2) });
      y += 0.4;
    }
    out.push({ kind: 'wood', size: [0.18, 1.6, 0.18], pos: [0, y + 0.8 + GAP, 0] });
    return out;
  },
});

/** Fontana: vasca ottagonale, colonna con coppa e una statua di pietra in cima. */
export const fountain = defineBuilder({
  id: 'fountain',
  footprint: (p) => num(p, 'radius', 2.8) + 2,
  build(p, rng) {
    const R = num(p, 'radius', 2.8);
    const out: PieceDesc[] = [];
    const N = 8;
    const step = (2 * Math.PI) / N;
    const t = 0.4;
    for (let c = 0; c < 2; c++) {
      for (let i = 0; i < N; i++) {
        const th = i * step + (c ? step / 2 : 0);
        const len = 2 * (R - t / 2) * Math.tan(step / 2) - GAP * 2;
        out.push({ kind: 'stone', size: [len, 0.35 - GAP, t], pos: [Math.sin(th) * R, c * 0.35 + 0.175, Math.cos(th) * R], quat: yawQuat(th), variant: rng.int(0, 2) });
      }
    }
    let y = 0;
    for (let i = 0; i < 3; i++) {
      out.push({ kind: 'stone', size: [0.7, 0.6 - GAP, 0.7], pos: [0, y + 0.3, 0], variant: i % 3 });
      y += 0.6;
    }
    out.push({ kind: 'stone', size: [1.8, 0.25 - GAP, 1.8], pos: [0, y + 0.125, 0], variant: 1 });
    y += 0.25;
    // statua: gambe, busto, braccio alzato, testa
    for (const s of [-1, 1]) out.push({ kind: 'stone', size: [0.26, 0.9 - GAP, 0.3], pos: [s * 0.15, y + 0.45, 0], variant: 0 });
    y += 0.9;
    out.push({ kind: 'stone', size: [0.9, 0.85 - GAP, 0.42], pos: [0, y + 0.425, 0], variant: 0 });
    y += 0.85;
    // spalle e testa; la torcia alzata appoggia sulla spalla destra
    out.push({ kind: 'stone', size: [0.36, 0.4, 0.36], pos: [0, y + 0.2 + GAP, 0], variant: 0 });
    out.push({ kind: 'stone', size: [0.18, 0.7, 0.18], pos: [0.33, y + 0.35 + GAP, 0], variant: 0 });
    out.push({ kind: 'glass', size: [0.24, 0.24, 0.24], pos: [0.33, y + 0.7 + 0.12 + GAP * 2, 0] });
    return out;
  },
});

/** Bancarelle del mercato in fila: pali, bancone, tenda inclinata, casse e bottiglie. */
export const marketStalls = defineBuilder({
  id: 'market-stalls',
  footprint: (p) => (num(p, 'count', 3) * 3.3) / 2 + 1.5,
  build(p, rng) {
    const n = Math.max(1, Math.round(num(p, 'count', 3)));
    const out: PieceDesc[] = [];
    for (let i = 0; i < n; i++) {
      const x0 = (i - (n - 1) / 2) * 3.3;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        out.push({ kind: 'wood', size: [0.12, 2.2, 0.12], pos: [x0 + sx * 1.2, 1.1, sz * 0.7] });
      }
      out.push({ kind: 'wood', size: [2.2, 0.08, 1.0], pos: [x0, 0.9, 0.05] });
      for (const s of [-1, 1]) out.push({ kind: 'wood', size: [0.08, 0.86 - GAP, 0.9], pos: [x0 + s * 0.95, 0.43, 0.05], variant: 2 });
      // tenda: telo chiaro inclinato sopra i pali
      out.push({ kind: 'plaster', size: [2.8, 0.05, 1.9], pos: [x0, 2.2 + 0.22, 0], quat: eulerQuat(0.18, 0, 0), variant: rng.int(0, 3) });
      for (let k = 0; k < 3; k++) {
        out.push({ kind: 'wood', size: [0.42, 0.32, 0.42], pos: [x0 - 0.7 + k * 0.6, 0.94 + 0.16 + GAP, 0.1], quat: yawQuat(rng.range(-0.2, 0.2)), variant: rng.int(0, 2) });
      }
      // bottiglie sul bancone, negli spazi tra le casse
      for (let k = 0; k < 2; k++) out.push({ kind: 'glass', size: [0.12, 0.32, 0.12], pos: [x0 - 0.4 + k * 0.6, 0.94 + 0.16 + GAP, 0.1] });
    }
    return out;
  },
});

/** Lampioni in fila: basamento, palo, lanterna di vetro e cappello. */
export const lampposts = defineBuilder({
  id: 'lampposts',
  footprint: (p) => ((num(p, 'count', 6) - 1) * num(p, 'spacing', 6)) / 2 + 1,
  build(p, rng) {
    const n = Math.max(1, Math.round(num(p, 'count', 6)));
    const sp = num(p, 'spacing', 6);
    const out: PieceDesc[] = [];
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * sp;
      out.push({ kind: 'stone', size: [0.45, 0.4, 0.45], pos: [x, 0.2, 0], variant: rng.int(0, 2) });
      out.push({ kind: 'wood', size: [0.14, 3.0, 0.14], pos: [x, 0.4 + 1.5 + GAP, 0], variant: 0 });
      out.push({ kind: 'glass', size: [0.36, 0.46, 0.36], pos: [x, 3.4 + 0.23 + GAP * 2, 0] });
      out.push({ kind: 'roof', size: [0.5, 0.1, 0.5], pos: [x, 3.86 + 0.05 + GAP * 3, 0], variant: rng.int(0, 2) });
    }
    return out;
  },
});

/** Colonnato: colonne a rocchi con base e capitello, architravi da una colonna all'altra. */
export const colonnade = defineBuilder({
  id: 'colonnade',
  footprint: (p) => ((num(p, 'count', 6) - 1) * 2.6) / 2 + 2,
  build(p, rng) {
    const n = Math.max(2, Math.round(num(p, 'count', 6)));
    const sp = 2.6;
    const out: PieceDesc[] = [];
    let topY = 0;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * sp;
      let y = 0;
      out.push({ kind: 'stone', size: [0.95, 0.3 - GAP, 0.95], pos: [x, y + 0.15, 0], variant: 1 });
      y += 0.3;
      for (let k = 0; k < 4; k++) {
        out.push({ kind: 'stone', size: [0.6, 0.9 - GAP, 0.6], pos: [x, y + 0.45, 0], quat: yawQuat(rng.range(-0.1, 0.1)), variant: rng.int(0, 2) });
        y += 0.9;
      }
      out.push({ kind: 'stone', size: [0.95, 0.3 - GAP, 0.95], pos: [x, y + 0.15, 0], variant: 1 });
      y += 0.3;
      topY = y;
    }
    for (let i = 0; i + 1 < n; i++) {
      const x = (i + 0.5 - (n - 1) / 2) * sp;
      out.push({ kind: 'stone', size: [sp - GAP, 0.5, 0.85], pos: [x, topY + 0.25 + GAP, 0], variant: rng.int(0, 2) });
    }
    return out;
  },
});

/**
 * Acquedotto ad archi: pilastri fino all'imposta e archi a gradoni (a mensola): a ogni fila il blocco sopra
 * il pilastro si allarga verso il centro dell'arco, finché l'ultima fila chiude. Ogni blocco è centrato su
 * un pilastro, quindi l'arco sta in piedi da solo e si sbriciola dove lo colpisci. Sopra, il canale.
 */
export const aqueduct = defineBuilder({
  id: 'aqueduct',
  footprint: (p) => (num(p, 'arches', 5) * 4) / 2 + 2.6,
  build(p, rng) {
    const n = Math.max(1, Math.round(num(p, 'arches', 5)));
    const span = 4;
    const pier = 1.2;
    const depth = 1.2;
    const rIn = (span - pier) / 2;
    const spring = 2.4;
    const out: PieceDesc[] = [];
    const L = n * span;
    const px = (i: number) => -L / 2 + i * span;
    // pilastri fino all'imposta
    const rows = 4;
    const bh = spring / rows;
    for (let i = 0; i <= n; i++) {
      for (let r = 0; r < rows; r++) out.push({ kind: 'stone', size: [pier - GAP, bh - GAP, depth], pos: [px(i), r * bh + bh / 2, 0], variant: rng.int(0, 2) });
    }
    // archi a gradoni: la luce di ogni fila segue un semicerchio
    const ch = 0.35;
    let y = spring;
    for (let k = 0; ; k++) {
      const mid = (k + 0.5) * ch;
      const half = mid < rIn ? Math.sqrt(rIn * rIn - mid * mid) : 0;
      const w = Math.min(span, span - 2 * half);
      for (let i = 0; i <= n; i++) {
        out.push({ kind: 'stone', size: [w - GAP, ch - GAP, depth], pos: [px(i), y + ch / 2, 0], variant: rng.int(0, 2) });
      }
      y += ch;
      if (half <= 0) break;
    }
    // piano e sponde del canale, da un pilastro all'altro
    for (let i = 0; i < n; i++) {
      const cx = -L / 2 + (i + 0.5) * span;
      out.push({ kind: 'stone', size: [span - GAP, 0.45, depth + 0.3], pos: [cx, y + 0.225 + GAP, 0], variant: 1 });
      for (const s of [-1, 1]) out.push({ kind: 'stone', size: [span - GAP, 0.4, 0.22], pos: [cx, y + 0.45 + 0.2 + GAP * 2, s * ((depth + 0.3) / 2 - 0.11)], variant: rng.int(0, 2) });
    }
    return out;
  },
});

export const CITY_BUILDERS = [townhouse, clockTower, fountain, marketStalls, lampposts, colonnade, aqueduct];
