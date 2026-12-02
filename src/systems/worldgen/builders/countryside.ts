// Strutture della periferia: fienile, mulino a vento, serra, staccionata, pozzo, carro, cataste, pali.
// Funzioni pure come le altre (parametri + seed → pezzi). Nessun pezzo ne compenetra un altro all'inizio:
// i pezzi nascono dormienti e si svegliano quando vengono colpiti.
import type { PieceDesc } from '../../destruction/pieces';
import { defineBuilder, eulerQuat, GAP, num, pitchedRoof, straightWall, yawQuat } from './common';

/** Fienile in assi di legno con portone, tetto a due falde e balle di fieno dentro e fuori. */
export const barn = defineBuilder({
  id: 'barn',
  footprint: (p) => Math.hypot(num(p, 'width', 8), num(p, 'depth', 6)) / 2 + 3,
  build(p, rng) {
    const W = num(p, 'width', 8);
    const D = num(p, 'depth', 6);
    const courses = 6;
    const brick: [number, number, number] = [1.4, 0.5, 0.24];
    const [, bh, bd] = brick;
    const hW = W / 2;
    const hD = D / 2;
    const out: PieceDesc[] = [];
    // portone: vuoto fino alla riga 7, alla riga 8 la trave prende il posto dei due pezzi centrali
    // assi sfalsate come i mattoni (reggono meglio); sopra il portone una trave lunga quanto il vuoto
    // della riga 5 (riga dispari: assi sfalsate di mezza lunghezza)
    const n = Math.max(1, Math.round(W / brick[0]));
    const L = W / n;
    const door = (u: number, c: number) => (c < 5 && Math.abs(u) < 1.5) || (c === 5 && Math.abs(u) < 1.9);
    let edge = W / 2;
    for (let k = 0; k <= n; k++) {
      const u = -W / 2 + k * L;
      if (Math.abs(u) >= 1.9) edge = Math.min(edge, Math.abs(u) - L / 2);
    }
    out.push(...straightWall({ cx: 0, cz: hD - bd / 2, y0: 0, length: W, courses, brick, kind: 'wood', rng, hole: door }));
    out.push({ kind: 'wood', size: [2 * edge - GAP * 2, bh - GAP, bd], pos: [0, 5 * bh + bh / 2, hD - bd / 2] });
    out.push(...straightWall({ cx: 0, cz: -hD + bd / 2, y0: 0, length: W, courses, brick, kind: 'wood', rng }));
    for (const s of [-1, 1]) {
      out.push(...straightWall({ cx: s * (hW - bd / 2), cz: 0, y0: 0, length: D - 2 * bd, courses, brick, kind: 'wood', rng, alongZ: true }));
    }
    const top = courses * bh;
    pitchedRoof(out, { W, D, top, rng, bh: 0.5, bd, wallKind: 'wood', pitchDeg: 28, tile: { w: 1.0, t: 0.08, l: 0.8 } });
    // balle di fieno: catasta sul fondo, dentro
    const bale: [number, number, number] = [1.1, 0.5, 0.7];
    for (let l = 0; l < 3; l++) {
      for (let i = 0; i < 4 - l; i++) {
        const x = -hW + bd + 0.3 + (i + l * 0.5) * (bale[0] + 0.02) + bale[0] / 2;
        for (const z of [-hD + bd + 0.1 + bale[2] / 2, -hD + bd + 0.1 + bale[2] * 1.5 + 0.02]) {
          out.push({ kind: 'hay', size: [bale[0] - GAP, bale[1] - GAP, bale[2] - GAP], pos: [x, l * bale[1] + bale[1] / 2, z], variant: rng.int(0, 2) });
        }
      }
    }
    // e qualche balla fuori, davanti al portone
    for (const [x, z, y] of [[-2.9, hD + 1.4, 0], [-1.75, hD + 1.4, 0], [-2.33, hD + 1.4, 1]] as const) {
      out.push({ kind: 'hay', size: [bale[0] - GAP, bale[1] - GAP, bale[2] - GAP], pos: [x, y * bale[1] + bale[1] / 2, z], variant: rng.int(0, 2) });
    }
    return out;
  },
});

/** Mulino a vento: torre tonda rastremata in pietra, cappello a gradoni e quattro pale con le vele. */
export const windmill = defineBuilder({
  id: 'windmill',
  footprint: (p) => num(p, 'radius', 2.6) + 4,
  build(p, rng) {
    const R0 = num(p, 'radius', 2.6);
    const courses = Math.round(num(p, 'courses', 16));
    const bh = 0.42;
    const bd = 0.45;
    const taper = 0.045;
    const out: PieceDesc[] = [];
    for (let c = 0; c < courses; c++) {
      const R = R0 - c * taper;
      const ri = R - bd / 2;
      const n = Math.max(8, Math.floor((2 * Math.PI * R) / 0.75));
      const step = (2 * Math.PI) / n;
      const len = 2 * ri * Math.tan(step / 2) - GAP * 2;
      for (let k = 0; k < n; k++) {
        const th = k * step + (c % 2 ? step / 2 : 0);
        const d = Math.atan2(Math.sin(th), Math.cos(th));
        if ((c < 5 && Math.abs(d) < 0.3) || (c === 5 && Math.abs(d) < 0.5)) continue; // porta (verso +z) e architrave
        if (c >= 9 && c <= 10 && Math.abs(Math.atan2(Math.sin(th - Math.PI), Math.cos(th - Math.PI))) < 0.15) continue; // finestrella
        out.push({ kind: 'stone', size: [len, bh - GAP, bd], pos: [Math.sin(th) * R, c * bh + bh / 2, Math.cos(th) * R], quat: yawQuat(th), variant: rng.int(0, 2) });
      }
    }
    out.push({ kind: 'wood', size: [1.1, bh - GAP, bd], pos: [0, 5 * bh + bh / 2, R0 - 5 * taper] });
    const top = courses * bh;
    const Rt = R0 - (courses - 1) * taper;
    // cappello: lastre di tegole sempre più piccole, una sull'altra
    for (let l = 0; l < 5; l++) {
      const s = 2 * Rt + 0.5 - l * 0.85;
      if (s < 0.5) break;
      out.push({ kind: 'roof', size: [s, 0.32 - GAP, s], pos: [0, top + l * 0.32 + 0.16, 0], variant: rng.int(0, 2) });
    }
    // mozzo e pale (a X), davanti alla torre verso +z
    const hubY = top - 0.7;
    // il mozzo sta davanti alle ultime file di pietre (un po' più larghe della cima)
    const hubZ = R0 - (courses - 3) * taper + bd / 2 + 0.35 + 0.08;
    out.push({ kind: 'wood', size: [0.7, 0.7, 0.7], pos: [0, hubY, hubZ] });
    const armZ = hubZ + 0.35 + 0.08 + GAP;
    for (let k = 0; k < 4; k++) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      const dx = Math.sin(a);
      const dy = Math.cos(a);
      const q = eulerQuat(0, 0, -a);
      out.push({ kind: 'wood', size: [0.18, 4.6, 0.12], pos: [dx * 2.75, hubY + dy * 2.75, armZ], quat: q });
      // vela: tela chiara accanto al braccio
      out.push({ kind: 'plaster', size: [0.9, 3.4, 0.05], pos: [dx * 3.1 + dy * 0.6, hubY + dy * 3.1 - dx * 0.6, armZ], quat: q, variant: 3 });
    }
    return out;
  },
});

/**
 * Serra: zoccolo di mattoni, pareti di blocchi di vetro (tanti pezzi che volano via), cordolo di legno e
 * tetto piano di vetro su travetti. Tutto appoggiato: sta in piedi finché non la colpisci.
 */
export const greenhouse = defineBuilder({
  id: 'greenhouse',
  footprint: (p) => Math.hypot(num(p, 'width', 6), num(p, 'depth', 4)) / 2 + 2,
  build(p, rng) {
    const W = num(p, 'width', 6);
    const D = num(p, 'depth', 4);
    const t = 0.24;
    const hW = W / 2;
    const hD = D / 2;
    const out: PieceDesc[] = [];
    const baseBrick: [number, number, number] = [0.6, 0.35, t];
    const pane: [number, number, number] = [0.6, 0.55, t];
    const walls = (brick: [number, number, number], kind: PieceDesc['kind'], y0: number, courses: number) => {
      out.push(...straightWall({ cx: 0, cz: hD - t / 2, y0, length: W, courses, brick, kind, rng, hole: (u) => Math.abs(u) < 0.6 }));
      out.push(...straightWall({ cx: 0, cz: -hD + t / 2, y0, length: W, courses, brick, kind, rng }));
      for (const s of [-1, 1]) out.push(...straightWall({ cx: s * (hW - t / 2), cz: 0, y0, length: D - 2 * t, courses, brick, kind, rng, alongZ: true }));
    };
    walls(baseBrick, 'brick', 0, 2);
    const glassY = 2 * baseBrick[1];
    walls(pane, 'glass', glassY, 3);
    // cordolo di legno sopra il davanti e il retro (fa anche da architrave della porta)
    const top = glassY + 3 * pane[1];
    out.push({ kind: 'wood', size: [W, 0.18, t], pos: [0, top + 0.09 + GAP, hD - t / 2] });
    out.push({ kind: 'wood', size: [W, 0.18, t], pos: [0, top + 0.09 + GAP, -hD + t / 2] });
    // travetti dal davanti al retro e tetto piano di vetro appoggiato sopra
    const ty = top + 0.18 + GAP * 2;
    const nJ = Math.max(2, Math.round(W / 1.2));
    const xj = (i: number) => -hW + 0.1 + ((W - 0.2) * i) / nJ;
    for (let i = 0; i <= nJ; i++) out.push({ kind: 'wood', size: [0.12, 0.14, D], pos: [xj(i), ty + 0.07, 0] });
    const rows = Math.max(2, Math.round(D / 0.7));
    for (let i = 0; i < nJ; i++) {
      for (let r = 0; r < rows; r++) {
        out.push({ kind: 'glass', size: [xj(i + 1) - xj(i) - GAP, 0.05, D / rows - GAP], pos: [(xj(i) + xj(i + 1)) / 2, ty + 0.14 + 0.025 + GAP, -hD + (D / rows) * (r + 0.5)] });
      }
    }
    // bancone con vasi al centro
    out.push({ kind: 'wood', size: [W * 0.55, 0.08, 0.7], pos: [0, 0.84, -hD * 0.3] });
    for (const sx of [-1, 1]) out.push({ kind: 'wood', size: [0.1, 0.8 - GAP, 0.6], pos: [sx * W * 0.24, 0.4, -hD * 0.3] });
    for (let i = 0; i < 4; i++) out.push({ kind: 'brick', size: [0.28, 0.3, 0.28], pos: [-W * 0.2 + i * W * 0.133, 0.88 + 0.15 + GAP, -hD * 0.3], variant: 2 });
    return out;
  },
});

/**
 * Staccionata: spezzoni di palo e traverse impilati a strati, ogni pezzo appoggiato su quello sotto
 * (le traverse vanno da un palo all'altro), così sta in piedi e si sfascia bene.
 */
export const fence = defineBuilder({
  id: 'fence',
  footprint: (p) => num(p, 'length', 16) / 2 + 1,
  build(p, rng) {
    const L = num(p, 'length', 16);
    const n = Math.max(1, Math.round(L / 2));
    const span = L / n;
    const post = 0.18;
    const rail = 0.12;
    const out: PieceDesc[] = [];
    let y = 0;
    for (const h of [0.42, 0.36]) {
      for (let i = 0; i <= n; i++) out.push({ kind: 'wood', size: [post, h - GAP, post], pos: [-L / 2 + i * span, y + h / 2, 0], variant: rng.int(0, 2) });
      y += h;
      for (let i = 0; i < n; i++) out.push({ kind: 'wood', size: [span - GAP, rail - GAP, 0.09], pos: [-L / 2 + (i + 0.5) * span, y + rail / 2, 0], variant: rng.int(0, 2) });
      y += rail;
    }
    // le punte dei pali sopra l'ultima traversa
    for (let i = 0; i <= n; i++) out.push({ kind: 'wood', size: [post, 0.2, post], pos: [-L / 2 + i * span, y + 0.1 + GAP, 0], variant: rng.int(0, 2) });
    return out;
  },
});

/** Pozzo: anello di pietra, due pali, trave e tettuccio. */
export const well = defineBuilder({
  id: 'well',
  footprint: () => 3,
  build(_p, rng) {
    const out: PieceDesc[] = [];
    const R = 1.0;
    const bh = 0.32;
    const bd = 0.32;
    for (let c = 0; c < 3; c++) {
      const n = 10;
      const step = (2 * Math.PI) / n;
      const len = 2 * (R - bd / 2) * Math.tan(step / 2) - GAP * 2;
      for (let k = 0; k < n; k++) {
        const th = k * step + (c % 2 ? step / 2 : 0);
        out.push({ kind: 'stone', size: [len, bh - GAP, bd], pos: [Math.sin(th) * R, c * bh + bh / 2, Math.cos(th) * R], quat: yawQuat(th), variant: rng.int(0, 2) });
      }
    }
    // pali in piedi sull'ultima fila dell'anello (a ±R c'è un blocco), trave e tettuccio piano sopra
    const ringTop = 3 * bh;
    const postH = 1.3;
    for (const s of [-1, 1]) out.push({ kind: 'wood', size: [0.2, postH, 0.2], pos: [s * R, ringTop + postH / 2 + GAP, 0] });
    const beamY = ringTop + postH + 0.07 + GAP * 2;
    out.push({ kind: 'wood', size: [2 * R + 0.5, 0.14, 0.22], pos: [0, beamY, 0] });
    out.push({ kind: 'roof', size: [2 * R + 0.9, 0.08, 1.2], pos: [0, beamY + 0.07 + 0.04 + GAP, 0], variant: rng.int(0, 2) });
    return out;
  },
});

/** Carro di legno con quattro ruote e un carico di fieno. */
export const cart = defineBuilder({
  id: 'cart',
  footprint: () => 2.5,
  build(_p, rng) {
    const out: PieceDesc[] = [];
    const L = 2.4;
    const Wd = 1.3;
    const floorY = 0.75;
    out.push({ kind: 'wood', size: [L, 0.08, Wd], pos: [0, floorY, 0] });
    const sideH = 0.4;
    const y = floorY + 0.04 + sideH / 2 + GAP;
    for (const s of [-1, 1]) {
      out.push({ kind: 'wood', size: [L, sideH, 0.06], pos: [0, y, s * (Wd / 2 - 0.03)] });
      out.push({ kind: 'wood', size: [0.06, sideH, Wd - 0.12 - 2 * GAP], pos: [s * (L / 2 - 0.03), y, 0] });
    }
    // ruote: blocchi sotto il pianale (che ci appoggia sopra)
    const wheel = floorY - 0.04 - GAP;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      out.push({ kind: 'wood', size: [0.7, wheel, 0.2], pos: [sx * 0.8, wheel / 2, sz * (Wd / 2 - 0.12)], variant: 2 });
    }
    const baleY = floorY + 0.04 + 0.25 + GAP;
    for (const x of [-0.58, 0.58]) out.push({ kind: 'hay', size: [1.05, 0.5 - GAP, 1.0], pos: [x, baleY, 0], variant: rng.int(0, 2) });
    out.push({ kind: 'hay', size: [1.05, 0.5 - GAP, 1.0], pos: [0, baleY + 0.5, 0], variant: rng.int(0, 2) });
    return out;
  },
});

/** Catasta di casse a piramide e qualche botte accanto. */
export const crates = defineBuilder({
  id: 'crates',
  footprint: () => 3,
  build(_p, rng) {
    const out: PieceDesc[] = [];
    const c = 0.8;
    for (let l = 0; l < 4; l++) {
      for (let i = 0; i < 4 - l; i++) {
        out.push({ kind: 'wood', size: [c - GAP, c - GAP, c - GAP], pos: [-1.2 + (i + l * 0.5) * c, l * c + c / 2, 0], quat: yawQuat((rng.next() - 0.5) * 0.06), variant: rng.int(0, 2) });
      }
    }
    for (const [x, z] of [[2.25, 0.35], [2.25, -0.5], [3.0, -0.1], [-2.3, 0.7]] as const) {
      out.push({ kind: 'wood', size: [0.62, 0.9, 0.62], pos: [x, 0.45, z], quat: yawQuat(0.4), variant: 2 });
    }
    return out;
  },
});

/** Pali della luce in fila, con traversa e isolatori di vetro. */
export const poles = defineBuilder({
  id: 'poles',
  footprint: (p) => (num(p, 'count', 4) - 1) * num(p, 'spacing', 9) * 0.5 + 1.5,
  build(p, rng) {
    const n = Math.max(1, Math.round(num(p, 'count', 4)));
    const sp = num(p, 'spacing', 9);
    const out: PieceDesc[] = [];
    const H = 7;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * sp;
      out.push({ kind: 'wood', size: [0.26, H, 0.26], pos: [x, H / 2, 0], variant: rng.int(0, 2) });
      out.push({ kind: 'wood', size: [1.9, 0.15, 0.2], pos: [x, H + 0.075 + GAP, 0] });
      for (const s of [-1, 1]) out.push({ kind: 'glass', size: [0.12, 0.22, 0.12], pos: [x + s * 0.8, H + 0.15 + 0.11 + GAP * 2, 0] });
    }
    return out;
  },
});

export const COUNTRYSIDE_BUILDERS = [barn, windmill, greenhouse, fence, well, cart, crates, poles];
