// Builder di strutture: funzioni PURE (parametri + seed → lista di pezzi). Niente three.js, niente fisica:
// si testano in isolamento e possono essere usati anche da un server.
import type { PieceDesc, PieceKind } from '../../destruction/pieces';
import type { Rng } from '../../../kernel/rng';

export interface StructureBuilder {
  id: string;
  /** raggio dell'area da spianare e da lasciare libera da alberi/erba alta */
  footprint(params: Record<string, unknown>): number;
  build(params: Record<string, unknown>, rng: Rng): PieceDesc[];
}

export function defineBuilder(b: StructureBuilder): StructureBuilder {
  return b;
}

export const GAP = 0.004;

export function num(params: Record<string, unknown>, key: string, def: number): number {
  const v = params[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : def;
}

export function yawQuat(yaw: number): [number, number, number, number] {
  return [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
}

export function eulerQuat(x: number, y: number, z: number): [number, number, number, number] {
  // ordine XYZ come three.js
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

/** Muro dritto lungo x, centrato in (cx, cz), con opzione aperture (x locali) per riga. */
export function straightWall(opts: {
  cx: number;
  cz: number;
  y0: number;
  length: number;
  courses: number;
  brick: [number, number, number];
  kind?: PieceKind;
  /** ruota il muro di 90° (lungo z) */
  alongZ?: boolean;
  offsetOdd?: boolean;
  hole?: (u: number, course: number) => boolean;
  variants?: number;
  /** colore fisso per tutti i pezzi (es. l'intonaco di una casa); altrimenti a caso tra `variants` */
  variant?: number;
  rng: Rng;
  crenel?: boolean;
}): PieceDesc[] {
  const out: PieceDesc[] = [];
  const [bl, bh, bd] = opts.brick;
  const n = Math.max(1, Math.round(opts.length / bl));
  const L = opts.length / n;
  for (let c = 0; c < opts.courses; c++) {
    const odd = c % 2 === 1 && opts.offsetOdd !== false;
    const count = odd ? n + 1 : n;
    for (let k = 0; k < count; k++) {
      let start = -opts.length / 2 + k * L - (odd ? L / 2 : 0);
      let end = start + L;
      start = Math.max(start, -opts.length / 2);
      end = Math.min(end, opts.length / 2);
      const len = end - start - GAP;
      if (len < L * 0.3) continue;
      const u = (start + end) / 2;
      if (opts.hole?.(u, c)) continue;
      const y = opts.y0 + c * bh + bh / 2;
      out.push({
        kind: opts.kind ?? 'brick',
        size: opts.alongZ ? [bd, bh - GAP, len] : [len, bh - GAP, bd],
        pos: opts.alongZ ? [opts.cx, y, opts.cz + u] : [opts.cx + u, y, opts.cz],
        variant: opts.variant ?? opts.rng.int(0, (opts.variants ?? 3) - 1),
      });
    }
  }
  if (opts.crenel) {
    const y = opts.y0 + opts.courses * bh + bh / 2;
    for (let k = 0; k < n; k += 2) {
      const u = -opts.length / 2 + k * L + L / 2;
      out.push({
        kind: opts.kind ?? 'brick',
        size: opts.alongZ ? [bd, bh - GAP, L - GAP] : [L - GAP, bh - GAP, bd],
        pos: opts.alongZ ? [opts.cx, y, opts.cz + u] : [opts.cx + u, y, opts.cz],
        variant: opts.rng.int(0, (opts.variants ?? 3) - 1),
      });
    }
  }
  return out;
}

/** Applica posizione e rotazione (yaw) della struttura a tutti i pezzi. */
export function placePieces(pieces: PieceDesc[], x: number, y: number, z: number, yaw: number): PieceDesc[] {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const qy = yawQuat(yaw);
  return pieces.map((p) => {
    const [px, py, pz] = p.pos;
    const q = p.quat ?? [0, 0, 0, 1];
    return {
      ...p,
      pos: [x + px * c + pz * s, y + py, z - px * s + pz * c],
      quat: mulQuat(qy, q),
    };
  });
}

export function mulQuat(a: [number, number, number, number], b: [number, number, number, number]): [number, number, number, number] {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ];
}

/**
 * Tetto a due falde con colmo lungo x, sopra muri alti `top` su una pianta W×D: timpani a gradoni sui
 * fianchi (stesso materiale dei muri), colmo, arcarecci e tegole. Generalizza il tetto del cottage.
 */
export function pitchedRoof(
  out: PieceDesc[],
  o: {
    W: number;
    D: number;
    top: number;
    rng: Rng;
    /** gradino dei timpani: altezza e spessore, materiale */
    bh?: number;
    bd?: number;
    wallKind?: PieceKind;
    roofKind?: PieceKind;
    pitchDeg?: number;
    tile?: { w: number; t: number; l: number };
    /** sporgenza del tetto oltre i timpani */
    overhang?: number;
    /** senza timpani (es. serra: falde appoggiate solo al colmo) */
    noGables?: boolean;
    /** colore fisso dei timpani */
    wallVariant?: number;
  },
): void {
  const bh = o.bh ?? 0.35;
  const bd = o.bd ?? 0.35;
  const hW = o.W / 2;
  const hD = o.D / 2;
  const tanA = Math.tan(((o.pitchDeg ?? 30) * Math.PI) / 180);
  const K = Math.max(1, Math.floor((hD * tanA) / bh));
  if (!o.noGables) {
    for (let k = 0; k < K; k++) {
      const half = hD - ((k + 1) * bh) / tanA;
      if (half < 0.3) break;
      for (const s of [-1, 1]) {
        out.push(
          ...straightWall({
            cx: s * (hW - bd / 2), cz: 0, y0: o.top + k * bh, length: half * 2, courses: 1,
            brick: [0.7, bh, bd], kind: o.wallKind ?? 'brick', rng: o.rng, alongZ: true, offsetOdd: false, variant: o.wallVariant,
          }),
        );
      }
    }
  }
  const ridgeY = o.top + K * bh;
  const len = o.W + 2 * (o.overhang ?? 0.35);
  out.push({ kind: 'wood', size: [len, 0.25, 0.25], pos: [0, ridgeY + 0.125, 0] });
  for (const s of [-1, 1]) {
    out.push({ kind: 'wood', size: [len, 0.25, 0.3], pos: [0, o.top + 0.125, s * (hD - bd / 2)] });
  }
  const eaveZ = hD - bd / 2;
  const eaveY = o.top + 0.25;
  const ridgeTop = ridgeY + 0.25;
  const S = Math.atan2(ridgeTop - eaveY, eaveZ);
  const slopeLen = (eaveZ + 0.35) / Math.cos(S);
  const tile = o.tile ?? { w: 0.62, t: 0.07, l: 0.48 };
  const rows = Math.ceil(slopeLen / (tile.l - 0.03));
  const cols = Math.max(1, Math.round(len / tile.w));
  for (const s of [-1, 1]) {
    for (let r = 0; r < rows; r++) {
      const d = (r + 0.5) * (tile.l - 0.03);
      out.push(
        ...Array.from({ length: cols }, (_, c) => ({
          kind: o.roofKind ?? ('roof' as PieceKind),
          size: [len / cols - 0.02, tile.t, tile.l] as [number, number, number],
          pos: [-len / 2 + (c + 0.5) * (len / cols) + (r % 2 ? 0.08 : -0.08), ridgeTop - d * Math.sin(S) + tile.t / 2 / Math.cos(S) + r * 0.004, s * d * Math.cos(S)] as [number, number, number],
          quat: eulerQuat(s * S, 0, 0),
          variant: o.rng.int(0, 2),
        })),
      );
    }
  }
}

/**
 * Parete "a campate" lungo x (o z): pilastri di blocchi tra finestre con davanzale, vetro e architrave.
 * Finestre pulite (niente mattoni sfalsati attorno al vuoto) e nessun pezzo che si compenetra.
 */
export function wallBays(
  out: PieceDesc[],
  o: {
    cx: number;
    cz: number;
    y0: number;
    length: number;
    height: number;
    thick: number;
    windows: number;
    rng: Rng;
    alongZ?: boolean;
    kind?: PieceKind;
    /** la campata centrale è una porta (solo con un numero dispari di finestre) */
    door?: boolean;
    blockH?: number;
    sill?: number;
    winH?: number;
    winW?: number;
    /** colore fisso dei blocchi (una casa = un intonaco) */
    variant?: number;
  },
): void {
  const n = Math.max(0, Math.round(o.windows));
  const ww = Math.min(o.winW ?? 1.0, (o.length * 0.6) / Math.max(1, n));
  const pw = (o.length - n * ww) / (n + 1);
  const bhWanted = o.blockH ?? 0.45;
  const rows = Math.max(1, Math.round(o.height / bhWanted));
  const bh = o.height / rows;
  const sill = Math.min(o.sill ?? 0.9, o.height * 0.4);
  const winH = Math.min(o.winH ?? 1.2, o.height - sill - 0.25);
  const kind = o.kind ?? 'plaster';
  const put = (u: number, y: number, w: number, h: number, t: number, k: PieceKind) => {
    out.push({
      kind: k,
      size: o.alongZ ? [t, h, w] : [w, h, t],
      pos: o.alongZ ? [o.cx, y, o.cz + u] : [o.cx + u, y, o.cz],
      variant: k === kind && o.variant !== undefined ? o.variant : o.rng.int(0, 3),
    });
  };
  let u = -o.length / 2;
  for (let b = 0; b < 2 * n + 1; b++) {
    const pier = b % 2 === 0;
    const w = pier ? pw : ww;
    const mid = u + w / 2;
    if (pier) {
      for (let r = 0; r < rows; r++) put(mid, o.y0 + r * bh + bh / 2, w - GAP, bh - GAP, o.thick, kind);
    } else {
      const isDoor = !!o.door && n % 2 === 1 && b === n;
      const openTop = isDoor ? Math.min(o.height - 0.3, 2.1) : sill + winH;
      if (!isDoor) {
        put(mid, o.y0 + sill / 2, w - GAP, sill - GAP, o.thick, kind);
        // vetro spesso quasi quanto il muro: l'architrave ci appoggia sopra
        put(mid, o.y0 + sill + winH / 2, w - 0.08, winH - GAP, o.thick * 0.85, 'glass');
      }
      put(mid, o.y0 + openTop + (o.height - openTop) / 2, w - GAP, o.height - openTop - GAP, o.thick, 'wood');
    }
    u += w;
  }
}
