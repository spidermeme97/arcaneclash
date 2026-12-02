// Gioco a due mani: associazione mani → canali, ruoli (lancio / scudo / seconda mano che lancia),
// correzione automatica delle etichette destra/sinistra, pizzico calibrato, mira al rilascio.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput, type OffHandMode } from '../src/systems/gestures/handInput';
import { HandChannel } from '../src/systems/gestures/handChannel';
import { DEFAULT_CALIBRATION } from '../src/systems/gestures/features';
import { emptyFrame, type InputEvent, type InputFrame } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource, Handedness } from '../src/adapters/handtracking/source';
import { handBindingsSchema } from '../src/sdk';
import bindings from '../content/bindings/hands.default';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import { POSES, synthHand } from './helpers/synthHand';

class FakeSource implements HandSource {
  readonly kind = 'replay' as const;
  readonly video = null;
  readonly stats = { hz: 30, inferenceMs: 0, delegate: 'replay' as const };
  next: HandFrame | null = null;
  async start(): Promise<void> {}
  stop(): void {}
  poll(): HandFrame | null {
    const f = this.next;
    this.next = null;
    return f;
  }
}

type PoseName = keyof typeof POSES;

/** Mano destra del giocatore: nell'immagine NON specchiata sta a sinistra (x piccola). */
function rightHand(pose: PoseName, label: Handedness = 'Right'): HandObservation {
  const { image, world } = synthHand(POSES[pose]!, { cx: 0.32 });
  return { handedness: label, score: 0.97, image, world };
}

/** Mano sinistra: specchio della destra, a destra nell'immagine non specchiata. */
function leftHand(pose: PoseName, label: Handedness = 'Left'): HandObservation {
  const cx = 0.68;
  const { image, world } = synthHand(POSES[pose]!, { cx });
  for (let i = 0; i < 21; i++) {
    world[i * 3] = -world[i * 3]!;
    image[i * 3] = 2 * cx - image[i * 3]!;
  }
  return { handedness: label, score: 0.97, image, world };
}

interface Rig {
  hands: HandInput;
  src: FakeSource;
  /** fa avanzare il tempo con queste mani; ritorna gli eventi e l'ultimo frame */
  play(ms: number, make: () => HandObservation[]): { events: InputEvent[]; last: InputFrame; frames: InputFrame[] };
}

async function rig(offMode: OffHandMode): Promise<Rig> {
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => sequences);
  hands.offHandMode = offMode;
  const src = new FakeSource();
  await hands.start(src);
  return {
    hands,
    src,
    play(ms, make) {
      const events: InputEvent[] = [];
      const frames: InputFrame[] = [];
      let last = emptyFrame();
      for (let t = 0; t < ms; t += 33) {
        vi.advanceTimersByTime(33);
        src.next = { t: performance.now(), hands: make() };
        last = emptyFrame();
        hands.poll(last, 0.033);
        events.push(...last.events);
        frames.push(last);
      }
      return { events, last, frames };
    },
  };
}

const casts = (ev: InputEvent[]) => ev.filter((e) => e.type === 'cast').map((e) => (e.type === 'cast' ? `${e.hand}:${e.phase}` : ''));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('due mani: ruoli', () => {
  it('destra lancia, sinistra a pugno alza lo scudo (e non lancia)', async () => {
    const r = await rig('shield');
    r.play(500, () => [rightHand('open'), leftHand('open')]);
    const up = r.play(400, () => [rightHand('open'), leftHand('fist')]);
    expect(up.last.shield).toBe(true);
    expect(casts(up.events)).toEqual([]);
    const cast = r.play(300, () => [rightHand('pinch'), leftHand('fist')]);
    expect(casts(cast.events)).toEqual(['main:begin']);
    expect(cast.last.shield).toBe(true);
    const down = r.play(300, () => [rightHand('open'), leftHand('open')]);
    expect(casts(down.events)).toEqual(['main:release']);
    expect(down.last.shield).toBe(false);
  });

  it('con la seconda mano che lancia: il pizzico della sinistra lancia con la mano "off"', async () => {
    const r = await rig('spells');
    r.play(500, () => [rightHand('open'), leftHand('open')]);
    const ev = r.play(300, () => [rightHand('open'), leftHand('pinch')]);
    expect(casts(ev.events)).toEqual(['off:begin']);
    expect(ev.last.offAim).not.toBeNull();
    expect(ev.last.offCastHeld).toBe(true);
    expect(ev.last.shield).toBe(false);
    const rel = r.play(200, () => [rightHand('open'), leftHand('open')]);
    expect(casts(rel.events)).toEqual(['off:release']);
  });

  it('si gioca anche con una mano sola', async () => {
    const r = await rig('shield');
    r.play(500, () => [rightHand('open')]);
    const ev = r.play(300, () => [rightHand('fist')]);
    expect(casts(ev.events)).toEqual(['main:begin']);
    expect(ev.frames.some((f) => f.shield)).toBe(false);
  });

  it('la mira delle due mani è indipendente', async () => {
    const r = await rig('spells');
    const ev = r.play(600, () => [rightHand('open'), leftHand('open')]);
    // destra a destra dello schermo, sinistra a sinistra
    expect(ev.last.aim.x).toBeGreaterThan(0);
    expect(ev.last.offAim!.x).toBeLessThan(ev.last.aim.x);
  });
});

describe('due mani: etichette del tracker', () => {
  it('se le etichette arrivano invertite, la posizione le corregge da sola', async () => {
    const r = await rig('shield');
    // il tracker chiama "Left" la mano destra e viceversa, sempre
    r.play(1200, () => [rightHand('open', 'Left'), leftHand('open', 'Right')]);
    expect(r.hands.status.labelsFlipped).toBe(true);
    const ev = r.play(300, () => [rightHand('pinch', 'Left'), leftHand('fist', 'Right')]);
    expect(casts(ev.events)).toEqual(['main:begin']);
    expect(ev.last.shield).toBe(true);
  });

  it('etichette corrette: nessuna inversione', async () => {
    const r = await rig('shield');
    r.play(1200, () => [rightHand('open'), leftHand('open')]);
    expect(r.hands.status.labelsFlipped).toBe(false);
  });
});

describe('una mano sola', () => {
  it('con l\'etichetta sbagliata la mano sola mira lo stesso (è la principale)', async () => {
    const r = await rig('spells');
    r.play(500, () => [rightHand('open', 'Left')]);
    expect(r.hands.status.main.engaged).toBe(true);
    const ev = r.play(300, () => [rightHand('open', 'Left')]);
    expect(ev.last.aimSource).toBe('hands');
    const cast = r.play(300, () => [rightHand('fist', 'Left')]);
    expect(casts(cast.events)).toEqual(['main:begin']);
  });

  it('se l\'etichetta salta da un frame all\'altro la mano resta agganciata', async () => {
    const r = await rig('spells');
    r.play(500, () => [rightHand('open')]);
    let n = 0;
    const ev = r.play(1500, () => [rightHand('open', n++ % 3 === 0 ? 'Left' : 'Right')]);
    expect(ev.frames.every((f) => f.aimSource === 'hands')).toBe(true);
    expect(r.hands.status.main.engaged).toBe(true);
    expect(r.hands.status.off.engaged).toBe(false);
  });

  it('un breve buco del tracking (1 s) non sgancia la mano', async () => {
    const r = await rig('spells');
    r.play(500, () => [rightHand('open')]);
    r.play(1000, () => []);
    const ev = r.play(100, () => [rightHand('open', 'Left')]);
    expect(r.hands.status.main.engaged).toBe(true);
    expect(ev.last.aimSource).toBe('hands');
  });

  it('una "mano" fantasma piccola e poco sicura (la felpa) non ruba la mano principale', async () => {
    const r = await rig('spells');
    // fantasma: pugno piccolo, stessa etichetta della mano vera, a volte prima nella lista
    const ghost = (): HandObservation => {
      const { image, world } = synthHand(POSES.fist!, { cx: 0.45, cy: 0.75, scale: 0.9 });
      return { handedness: 'Right', score: 0.7, image, world };
    };
    let n = 0;
    const both = (pose: PoseName) => () => (n++ % 2 ? [ghost(), rightHand(pose)] : [rightHand(pose), ghost()]);
    r.play(600, both('open'));
    expect(r.hands.status.main.engaged).toBe(true);
    expect(r.hands.status.off.present).toBe(false);
    const ev = r.play(300, both('pinch'));
    expect(casts(ev.events)).toEqual(['main:begin']);
    // la felpa da sola, appena persa la mano vera, non prende il suo posto
    const alone = r.play(300, () => [ghost()]);
    expect(alone.frames.every((f) => !f.events.some((e) => e.type === 'cast' && e.phase === 'begin'))).toBe(true);
    expect(r.hands.status.main.present).toBe(false);
  });

  it('a due mani, se la principale esce, la libera agganciata resta la libera', async () => {
    const r = await rig('spells');
    r.play(500, () => [rightHand('open'), leftHand('open')]);
    const ev = r.play(300, () => [leftHand('pinch')]);
    expect(casts(ev.events)).toEqual(['off:begin']);
  });
});

describe('mira mentre si lancia', () => {
  /** mano destra in una posizione a scelta (cx nell'immagine NON specchiata) */
  const handAt = (pose: PoseName, cx: number): HandObservation => {
    const { image, world } = synthHand(POSES[pose]!, { cx });
    return { handedness: 'Right', score: 0.97, image, world };
  };
  const castAims = (frames: InputFrame[], phase: 'begin' | 'release') =>
    frames.filter((f) => f.events.some((e) => e.type === 'cast' && e.phase === phase)).map((f) => f.aim.x);

  it('chiudere il pugno sposta il palmo, ma non la mira (inizio e rilascio)', async () => {
    const r = await rig('spells');
    const open = r.play(600, () => [handAt('open', 0.32)]);
    const aimOpen = open.last.aim.x;
    // il palmo "salta" chiudendo la mano: quanto si sposterebbe la mira senza correzione
    const jumped = await rig('spells');
    const jumpedAim = jumped.play(600, () => [handAt('open', 0.36)]).last.aim.x;
    const rawJump = Math.abs(jumpedAim - aimOpen);
    expect(rawJump).toBeGreaterThan(0.1);

    const hold = r.play(400, () => [handAt('fist', 0.36)]);
    const [begin] = castAims(hold.frames, 'begin');
    expect(Math.abs(begin! - aimOpen)).toBeLessThan(rawJump * 0.25);
    // durante la carica la mira resta vicina a dove puntavi
    expect(Math.abs(hold.last.aim.x - aimOpen)).toBeLessThan(rawJump * 0.25);
    const rel = r.play(200, () => [handAt('open', 0.32)]);
    const [release] = castAims(rel.frames, 'release');
    expect(Math.abs(release! - aimOpen)).toBeLessThan(rawJump * 0.25);
  });

  it('durante la carica si mira ancora, a sensibilità ridotta', async () => {
    const r = await rig('spells');
    r.play(600, () => [handAt('open', 0.32)]);
    r.play(300, () => [handAt('fist', 0.32)]);
    const start = r.play(100, () => [handAt('fist', 0.32)]).last.aim.x;
    const moved = r.play(500, () => [handAt('fist', 0.22)]).last.aim.x;
    // senza carica lo stesso spostamento della mano
    const free = await rig('spells');
    const a0 = free.play(600, () => [handAt('open', 0.32)]).last.aim.x;
    const a1 = free.play(500, () => [handAt('open', 0.22)]).last.aim.x;
    const ratio = (moved - start) / (a1 - a0);
    expect(ratio).toBeGreaterThan(0.35);
    expect(ratio).toBeLessThan(0.65);
  });
});

describe('comfort', () => {
  it('il pizzico calibrato allarga la soglia (mai più severa del default)', async () => {
    const r = await rig('shield');
    r.hands.calibration = { ...DEFAULT_CALIBRATION, pinchClose: 0.25 };
    expect(r.hands.poseParams.pinchClose).toBeCloseTo(0.35);
    expect(r.hands.poseParams.pinchOpen).toBeCloseTo(0.48);
    // una calibrazione storta (pizzico misurato male) non alza troppo le soglie: la mano aperta deve agganciare
    r.hands.calibration = { ...DEFAULT_CALIBRATION, pinchClose: 0.38 };
    expect(r.hands.poseParams.pinchClose).toBeCloseTo(0.4);
    expect(r.hands.poseParams.pinchOpen).toBeCloseTo(0.5);
    r.hands.calibration = { ...DEFAULT_CALIBRATION, pinchClose: 0.05 };
    expect(r.hands.poseParams.pinchClose).toBeCloseTo(0.32);
  });

  it('al rilascio si usa la mira di ~100 ms prima (aprire la mano sposta il palmo)', () => {
    const ch = new HandChannel('Right', () => poses, () => sequences);
    for (let t = 0; t <= 200; t += 20) ch.pushAim(t / 200, 0, t);
    const out = { x: 0, y: 0 };
    ch.aimAgo(110, 200, out);
    expect(out.x).toBeLessThanOrEqual(0.45);
    expect(out.x).toBeGreaterThanOrEqual(0.35);
  });

  it('la scatola della mano libera è quella principale specchiata', async () => {
    const r = await rig('shield');
    r.hands.calibration = { ...DEFAULT_CALIBRATION, boxMin: [0.5, 0.2], boxMax: [0.9, 0.7] };
    // la sinistra a x specchiata ~0.3 deve cadere dentro la sua scatola [0.1, 0.5]
    r.play(600, () => [rightHand('open'), leftHand('open')]);
    const c = r.hands.status.off.cursor!;
    expect(c.x).toBeGreaterThan(0);
    expect(c.x).toBeLessThan(1);
  });
});
