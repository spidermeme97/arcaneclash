// Mani sintetiche per i test: 21 punti generati da angoli delle dita.
// Convenzione MediaPipe: world in metri con y verso il basso; image normalizzata [0..1] non specchiata.

export interface SynthPose {
  /** piegatura 0 (disteso) .. 1 (chiuso) per pollice, indice, medio, anulare, mignolo */
  curl: [number, number, number, number, number];
  /** pollice e indice che si toccano */
  pinch?: boolean;
}

export const POSES: Record<string, SynthPose> = {
  open: { curl: [0, 0, 0, 0, 0] },
  fist: { curl: [1, 1, 1, 1, 1] },
  point: { curl: [1, 0, 1, 1, 1] },
  victory: { curl: [1, 0, 0, 1, 1] },
  pinch: { curl: [0.3, 0.35, 0, 0, 0], pinch: true },
  three: { curl: [1, 0, 0, 0, 1] },
};

type V = [number, number, number];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];

/** Dito nel piano y-z della mano (y su = verso le punte, -z = verso la camera, lato palmo). */
function finger(base: V, lengths: [number, number, number], curl: number): V[] {
  const angles = [80 * curl, 100 * curl, 70 * curl].map((d) => (d * Math.PI) / 180);
  const pts: V[] = [base];
  let acc = 0;
  let p = base;
  for (let i = 0; i < 3; i++) {
    acc += angles[i]!;
    p = add(p, mul([0, Math.cos(acc), -Math.sin(acc)], lengths[i]!));
    pts.push(p);
  }
  return pts;
}

export function synthHand(pose: SynthPose, opts: { cx?: number; cy?: number; scale?: number } = {}): { image: Float32Array; world: Float32Array } {
  const [ct, ci, cm, cr, cp] = pose.curl;
  const pts: V[] = new Array(21);
  pts[0] = [0, 0, 0];
  // pollice: da disteso (aperto di lato) a ripiegato sul palmo
  const tExt: V[] = [[0.02, 0.02, -0.01], [0.045, 0.04, -0.02], [0.07, 0.058, -0.025], [0.09, 0.075, -0.02]];
  const tFold: V[] = [[0.02, 0.02, -0.01], [0.035, 0.045, -0.025], [0.025, 0.065, -0.04], [0.008, 0.075, -0.045]];
  for (let i = 0; i < 4; i++) {
    const a = tExt[i]!;
    const b = tFold[i]!;
    pts[i + 1] = [a[0] + (b[0] - a[0]) * ct, a[1] + (b[1] - a[1]) * ct, a[2] + (b[2] - a[2]) * ct];
  }
  const bases: V[] = [[0.025, 0.09, 0], [0.005, 0.095, 0], [-0.015, 0.09, 0], [-0.033, 0.08, 0]];
  const lens: Array<[number, number, number]> = [[0.045, 0.025, 0.02], [0.05, 0.03, 0.022], [0.045, 0.028, 0.02], [0.035, 0.02, 0.018]];
  const curls = [ci, cm, cr, cp];
  for (let f = 0; f < 4; f++) {
    const seg = finger(bases[f]!, lens[f]!, curls[f]!);
    for (let k = 0; k < 4; k++) pts[5 + f * 4 + k] = seg[k]!;
  }
  if (pose.pinch) {
    // la punta del pollice raggiunge la punta dell'indice
    const tip = pts[8]!;
    pts[4] = [tip[0] + 0.004, tip[1] - 0.004, tip[2] - 0.004];
    pts[3] = [(pts[2]![0] + pts[4]![0]) / 2 + 0.01, (pts[2]![1] + pts[4]![1]) / 2, (pts[2]![2] + pts[4]![2]) / 2];
  }
  const world = new Float32Array(63);
  const image = new Float32Array(63);
  const s = opts.scale ?? 1.7;
  const cx = opts.cx ?? 0.5;
  const cy = opts.cy ?? 0.62;
  for (let i = 0; i < 21; i++) {
    const [x, y, z] = pts[i]!;
    // centro della mano ~ (0, 0.06, 0); MediaPipe: y verso il basso
    world[i * 3] = x;
    world[i * 3 + 1] = -(y - 0.06);
    world[i * 3 + 2] = z;
    image[i * 3] = cx + x * s * 0.75;
    image[i * 3 + 1] = cy - y * s;
    image[i * 3 + 2] = z;
  }
  return { image, world };
}

/** Sessione registrata sintetica: sequenza di [posa, durata ms] a 30 Hz. */
export function synthSession(script: Array<[keyof typeof POSES | 'none', number, { cx?: number; cy?: number }?]>) {
  const frames: Array<{ t: number; hands: Array<{ h: 'Right'; s: number; img: number[]; w: number[] }> }> = [];
  let t = 0;
  for (const [pose, ms, pos] of script) {
    for (let k = 0; k < ms; k += 33) {
      if (pose === 'none') frames.push({ t, hands: [] });
      else {
        const { image, world } = synthHand(POSES[pose]!, pos);
        frames.push({ t, hands: [{ h: 'Right', s: 0.97, img: Array.from(image), w: Array.from(world) }] });
      }
      t += 33;
    }
  }
  return { version: 1 as const, createdAt: '2026-11-30T00:00:00.000Z', frames };
}

// ── modulo D: segni (aggiunte) ──
/** Pose dei segni dell'Intonazione (vedi content/gestures/signs.ts). */
export const SIGN_POSES: Record<string, SynthPose> = {
  /** Sigillo Corna: indice e mignolo distesi, medio e anulare piegati, pollice ripiegato */
  horns: { curl: [1, 0, 1, 1, 0] },
  /** Sigillo Onda: pollice e mignolo distesi, le altre dita piegate */
  shaka: { curl: [0, 1, 1, 1, 0] },
  /** solo mignolo disteso (mezzo segno: non deve valere come nessun segno) */
  pinkyOnly: { curl: [1, 1, 1, 1, 0] },
};

/**
 * Mano sintetica ruotata attorno al centro (gradi): `rx` attorno all'asse orizzontale (90 = palmo in su,
 * -90 = palmo in giù), `rz` nel piano dell'immagine (180 = dita in giù). Image ricalcolata dal mondo ruotato.
 */
export function synthHandRotated(
  pose: SynthPose,
  rot: { rx?: number; rz?: number },
  opts: { cx?: number; cy?: number; scale?: number } = {},
): { image: Float32Array; world: Float32Array } {
  const { world } = synthHand(pose, opts);
  const ax = ((rot.rx ?? 0) * Math.PI) / 180;
  const az = ((rot.rz ?? 0) * Math.PI) / 180;
  const s = opts.scale ?? 1.7;
  const cx = opts.cx ?? 0.5;
  const cy = opts.cy ?? 0.62;
  const outW = new Float32Array(63);
  const outI = new Float32Array(63);
  for (let i = 0; i < 21; i++) {
    let x = world[i * 3]!;
    let y = world[i * 3 + 1]!;
    let z = world[i * 3 + 2]!;
    // attorno a x: y-z
    const y1 = y * Math.cos(ax) - z * Math.sin(ax);
    const z1 = y * Math.sin(ax) + z * Math.cos(ax);
    y = y1;
    z = z1;
    // attorno a z: x-y
    const x2 = x * Math.cos(az) - y * Math.sin(az);
    const y2 = x * Math.sin(az) + y * Math.cos(az);
    x = x2;
    y = y2;
    outW[i * 3] = x;
    outW[i * 3 + 1] = y;
    outW[i * 3 + 2] = z;
    // stessa proiezione di synthHand (mondo con y in giù, centro mano ~ origine)
    outI[i * 3] = cx + x * s * 0.75;
    outI[i * 3 + 1] = cy - (0.06 - y) * s;
    outI[i * 3 + 2] = z;
  }
  return { image: outI, world: outW };
}
