// Testa e braccia (prova): angoli della testa dai punti del viso, visuale a "levetta" con zona morta,
// corsa con le braccia alternate, e il dispositivo che li trasforma in intenti.
import { describe, expect, it } from 'vitest';
import { FACE, headPoseFromFace } from '../src/adapters/bodytracking/headPose';
import { ARM, ARM_POINTS, type BodyFrame, type BodySource, type HeadPose } from '../src/adapters/bodytracking/source';
import { HeadLook, curve } from '../src/systems/body/headLook';
import { ArmSwing } from '../src/systems/body/armSwing';
import { BodyInput } from '../src/systems/body/bodyInput';
import { emptyFrame } from '../src/systems/input/intents';

const DEG = Math.PI / 180;
const ASPECT = 4 / 3;

/** Viso sintetico: punti 3D di una testa ruotata (yaw a sinistra del giocatore, pitch in su, roll a sinistra), proiettati come MediaPipe. */
function synthFace(yaw: number, pitch: number, roll: number): Float32Array {
  const p = new Float32Array(478 * 3);
  // unità = altezza dell'immagine; x a destra NELL'IMMAGINE (la destra del giocatore è a sinistra), y in giù, z lontano
  const pts: Record<number, [number, number, number]> = {
    [FACE.rCheek]: [-0.09, 0.01, 0.03],
    [FACE.lCheek]: [0.09, 0.01, 0.03],
    [FACE.forehead]: [0, -0.11, 0.01],
    [FACE.chin]: [0, 0.12, 0.01],
    [FACE.rEye]: [-0.06, -0.03, 0.0],
    [FACE.lEye]: [0.06, -0.03, 0.0],
  };
  for (const [k, v] of Object.entries(pts)) {
    let [x, y, z] = v;
    // roll (nel piano dell'immagine)
    [x, y] = [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll)];
    // pitch: guardando in su il mento viene avanti
    [y, z] = [y * Math.cos(pitch) + z * Math.sin(pitch), -y * Math.sin(pitch) + z * Math.cos(pitch)];
    // yaw: girando a sinistra la guancia sinistra (a destra nell'immagine) si allontana
    [x, z] = [x * Math.cos(yaw) - z * Math.sin(yaw), x * Math.sin(yaw) + z * Math.cos(yaw)];
    const i = Number(k) * 3;
    p[i] = 0.5 + x / ASPECT;
    p[i + 1] = 0.5 + y;
    p[i + 2] = z / ASPECT;
  }
  return p;
}

const pose = (): HeadPose => ({ yaw: 0, pitch: 0, roll: 0, gazeYaw: 0, gazePitch: 0 });

describe('angoli della testa dal viso', () => {
  it('testa dritta = zero', () => {
    const h = headPoseFromFace(synthFace(0, 0, 0), ASPECT, pose());
    expect(Math.abs(h.yaw)).toBeLessThan(0.5 * DEG);
    expect(Math.abs(h.pitch)).toBeLessThan(0.5 * DEG);
    expect(Math.abs(h.roll)).toBeLessThan(0.5 * DEG);
  });

  it('girare, alzare e inclinare la testa danno il segno e l’ampiezza giusti', () => {
    expect(headPoseFromFace(synthFace(20 * DEG, 0, 0), ASPECT, pose()).yaw / DEG).toBeCloseTo(20, 0);
    expect(headPoseFromFace(synthFace(-15 * DEG, 0, 0), ASPECT, pose()).yaw / DEG).toBeCloseTo(-15, 0);
    expect(headPoseFromFace(synthFace(0, 12 * DEG, 0), ASPECT, pose()).pitch / DEG).toBeCloseTo(12, 0);
    expect(headPoseFromFace(synthFace(0, -12 * DEG, 0), ASPECT, pose()).pitch / DEG).toBeCloseTo(-12, 0);
    expect(headPoseFromFace(synthFace(0, 0, 10 * DEG), ASPECT, pose()).roll / DEG).toBeCloseTo(10, 0);
  });

  it('movimenti combinati restano separati abbastanza', () => {
    const h = headPoseFromFace(synthFace(15 * DEG, -10 * DEG, 5 * DEG), ASPECT, pose());
    expect(Math.abs(h.yaw / DEG - 15)).toBeLessThan(3);
    expect(Math.abs(h.pitch / DEG + 10)).toBeLessThan(3);
  });
});

/** Fa scorrere la testa su HeadLook a 30 Hz per `ms`, ritornando l'ultimo tempo. */
function feed(look: HeadLook, from: number, ms: number, yawDeg: number, pitchDeg = 0): number {
  let t = from;
  for (; t < from + ms; t += 33) look.ingest({ yaw: yawDeg * DEG, pitch: pitchDeg * DEG, roll: 0, gazeYaw: 0, gazePitch: 0 }, t);
  return t;
}

describe('visuale con la testa', () => {
  it('curva: ferma nella zona morta, piena oltre', () => {
    expect(curve(5 * DEG, 7 * DEG, 24 * DEG)).toBe(0);
    expect(curve(-30 * DEG, 7 * DEG, 24 * DEG)).toBe(-1);
    const mid = curve(15 * DEG, 7 * DEG, 24 * DEG);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(0.5);
  });

  it('prima misura il neutro, poi gira dalla parte della testa', () => {
    const look = new HeadLook();
    // il giocatore tiene la testa un po' girata di suo: quello è il suo "dritto"
    let t = feed(look, 0, 700, 6, -4);
    expect(look.ready).toBe(true);
    expect(look.update(t).yaw).toBe(0);
    // piccolo movimento naturale: niente
    t = feed(look, t, 300, 9, -2);
    expect(look.update(t).yaw).toBe(0);
    expect(look.update(t).pitch).toBe(0);
    // testa a sinistra di 20°: la visuale gira a sinistra (yaw positivo)
    t = feed(look, t, 400, 26, -4);
    expect(look.update(t).yaw).toBeGreaterThan(0.5);
    // a destra
    t = feed(look, t, 400, -14, -4);
    expect(look.update(t).yaw).toBeLessThan(-0.5);
    // su
    t = feed(look, t, 400, 6, 22);
    expect(look.update(t).pitch).toBeGreaterThan(0.2);
    expect(look.update(t).yaw).toBe(0);
  });

  it('si ferma subito se il viso si perde', () => {
    const look = new HeadLook();
    let t = feed(look, 0, 700, 0);
    t = feed(look, t, 300, 30);
    expect(look.update(t).yaw).toBeGreaterThan(0);
    look.ingest(null, t + 33);
    expect(look.update(t + 400).yaw).toBe(0);
  });

  it('il neutro segue piano la postura dentro la zona morta', () => {
    const look = new HeadLook();
    let t = feed(look, 0, 700, 0);
    t = feed(look, t, 20000, 5);
    expect(look.neutral.yaw / DEG).toBeGreaterThan(3);
    // e la stessa testa che prima girava appena ora è più vicina al neutro
    t = feed(look, t, 300, 14);
    const r = look.update(t).yaw;
    const fresh = new HeadLook();
    let t2 = feed(fresh, 0, 700, 0);
    t2 = feed(fresh, t2, 300, 14);
    expect(r).toBeLessThan(fresh.update(t2).yaw);
  });

  it('ricentrare prende il nuovo dritto', () => {
    const look = new HeadLook();
    let t = feed(look, 0, 700, 0);
    look.recenter();
    t = feed(look, t, 700, 25);
    expect(look.ready).toBe(true);
    expect(look.update(t).yaw).toBe(0);
  });
});

/** Braccia sintetiche: spalle ferme, polsi che oscillano su e giù (fase in radianti, ampiezza in larghezze di spalle). */
function arms(t: number, opts: { hz?: number; amp?: number; phaseR?: number; left?: boolean; right?: boolean }): BodyFrame {
  const a = new Float32Array(ARM_POINTS * 3);
  const sw = 0.25;
  const set = (i: number, x: number, y: number, v: number) => {
    a[i * 3] = x;
    a[i * 3 + 1] = y;
    a[i * 3 + 2] = v;
  };
  set(ARM.lShoulder, 0.62, 0.45, 0.99);
  set(ARM.rShoulder, 0.37, 0.45, 0.99);
  const w = 2 * Math.PI * (opts.hz ?? 2) * (t / 1000);
  const amp = (opts.amp ?? 0.4) * sw;
  set(ARM.lElbow, 0.66, 0.62, 0.9);
  set(ARM.rElbow, 0.33, 0.62, 0.9);
  set(ARM.lWrist, 0.66, 0.7 + amp * Math.sin(w), opts.left === false ? 0.1 : 0.9);
  set(ARM.rWrist, 0.33, 0.7 + amp * Math.sin(w + (opts.phaseR ?? Math.PI)), opts.right === false ? 0.1 : 0.9);
  if (opts.left === false) a[ARM.lElbow * 3 + 2] = 0.1;
  if (opts.right === false) a[ARM.rElbow * 3 + 2] = 0.1;
  return { t, kind: 'pose', head: null, arms: a };
}

function swing(s: ArmSwing, from: number, ms: number, opts: Parameters<typeof arms>[1], hz = 15): number {
  let t = from;
  for (; t < from + ms; t += 1000 / hz) s.ingest(arms(t, opts));
  return t;
}

describe('corsa con le braccia', () => {
  it('braccia alternate = corsa; ferme = stop', () => {
    const s = new ArmSwing();
    let t = swing(s, 0, 1500, {});
    expect(s.running).toBe(true);
    expect(s.correlation).toBeLessThan(-0.5);
    t = swing(s, t, 800, { amp: 0 });
    expect(s.update(t)).toBe(false);
  });

  it('braccia che salgono e scendono insieme non fanno correre', () => {
    const s = new ArmSwing();
    swing(s, 0, 2000, { phaseR: 0 });
    expect(s.running).toBe(false);
  });

  it('movimenti piccoli (mira, tremolio) non fanno correre', () => {
    const s = new ArmSwing();
    swing(s, 0, 2000, { amp: 0.06 });
    expect(s.running).toBe(false);
  });

  it('un solo braccio in vista: corre se il ritmo continua', () => {
    const s = new ArmSwing();
    swing(s, 0, 1500, { left: false });
    expect(s.running).toBe(true);
  });

  it('un solo gesto (una Spazzata, un’Alzata) non fa correre', () => {
    const s = new ArmSwing();
    // un polso sale e scende una volta in 600 ms, l'altro fermo
    let t = 0;
    for (; t < 600; t += 66) s.ingest(arms(t, { hz: 0.8, amp: 0.8, right: true, phaseR: 0 }));
    expect(s.running).toBe(false);
  });

  it('se il corpo sparisce la corsa si ferma', () => {
    const s = new ArmSwing();
    const t = swing(s, 0, 1500, {});
    expect(s.running).toBe(true);
    expect(s.update(t + 1000)).toBe(false);
  });
});

class FakeBody implements BodySource {
  readonly stats = { faceHz: 0, poseHz: 0, faceMs: 0, poseMs: 0, delegate: 'replay' as const };
  queue: BodyFrame[] = [];
  async start(): Promise<void> {}
  stop(): void {}
  poll(): BodyFrame | null {
    return this.queue.shift() ?? null;
  }
}

describe('dispositivo testa e braccia', () => {
  it('trasforma la testa in rotazione della visuale solo se attivo', async () => {
    const dev = new BodyInput();
    const src = new FakeBody();
    await dev.start(src);
    const frame = emptyFrame();
    let t = 0;
    for (; t < 700; t += 33) src.queue.push({ t, kind: 'face', head: { yaw: 0, pitch: 0, roll: 0, gazeYaw: 0, gazePitch: 0 }, arms: null });
    for (let k = 0; k < 10; k++, t += 33) src.queue.push({ t, kind: 'face', head: { yaw: 30 * DEG, pitch: 0, roll: 0, gazeYaw: 0, gazePitch: 0 }, arms: null });
    dev.poll(frame, 1 / 60, t);
    expect(frame.look.yaw).toBe(0); // spento
    dev.headLook = true;
    dev.poll(frame, 1 / 60, t);
    expect(frame.look.yaw).toBeGreaterThan(0);
  });

  it('correndo con le braccia si va avanti e le mani non lanciano', async () => {
    const dev = new BodyInput();
    const src = new FakeBody();
    await dev.start(src);
    dev.armRun = true;
    let t = 0;
    for (; t < 1500; t += 66) src.queue.push(arms(t, {}));
    const frame = emptyFrame();
    frame.aimSource = 'hands';
    frame.castHeld = true;
    frame.events.push({ type: 'gesture', id: 'sweep', hand: 'main', strength: 1 }, { type: 'cast', phase: 'begin', source: 'hands', hand: 'main' }, { type: 'reset' });
    dev.poll(frame, 1 / 60, t);
    expect(frame.move.z).toBe(1);
    expect(frame.sprint).toBe(true);
    expect(frame.castHeld).toBe(false);
    expect(frame.events.some((e) => e.type === 'gesture')).toBe(false);
    expect(frame.events.some((e) => e.type === 'cast' && e.phase === 'begin')).toBe(false);
    // annulla un lancio in carica appena si parte
    expect(frame.events.filter((e) => e.type === 'cast' && e.phase === 'cancel')).toHaveLength(2);
  });
});

import { rescueCrop, wristsToRescue } from '../src/adapters/handtracking/rescue';

describe('recupero delle mani dal corpo', () => {
  const a = arms(0, { amp: 0 }).arms!;
  it('cerca solo i polsi visibili senza una mano riconosciuta vicina', () => {
    const out: number[] = [];
    expect(wristsToRescue(a, new Float32Array(0), 0, ASPECT, out)).toEqual([ARM.lWrist, ARM.rWrist]);
    // una mano riconosciuta sul polso destro
    const hw = Float32Array.from([a[ARM.rWrist * 3]! + 0.01, a[ARM.rWrist * 3 + 1]!]);
    expect(wristsToRescue(a, hw, 1, ASPECT, out)).toEqual([ARM.lWrist]);
  });

  it('il ritaglio sta oltre il polso, dentro l’immagine', () => {
    const c = rescueCrop(a, ARM.lWrist, 640, 480, { x: 0, y: 0, side: 0 });
    expect(c.x).toBeGreaterThanOrEqual(0);
    expect(c.y + c.side).toBeLessThanOrEqual(480);
    expect(c.side).toBeGreaterThanOrEqual(0.2 * 480);
    // il centro è più in basso del polso (l'avambraccio scende verso la mano)
    expect(c.y + c.side / 2).toBeGreaterThan(a[ARM.lWrist * 3 + 1]! * 480 - 1);
  });
});
