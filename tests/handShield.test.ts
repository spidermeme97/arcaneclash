// Scudo con qualsiasi mano ("mani libere"): spinta del palmo verso la camera, scudo largo con due mani,
// passaggio rapido dalla parata al lancio, nessuno scudo per sbaglio avvicinando piano la mano.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { EventBus } from '../src/kernel/events';
import type { GameEvents } from '../src/game/context';
import { HandInput, type OffHandMode } from '../src/systems/gestures/handInput';
import { emptyFrame, type InputEvent, type InputFrame } from '../src/systems/input/intents';
import type { HandFrame, HandObservation, HandSource } from '../src/adapters/handtracking/source';
import { handBindingsSchema } from '../src/sdk';
import { ShieldSystem } from '../src/gameplay/shield';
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
/** grandezza della mano nell'immagine: 1,7 = alla distanza di calibrazione, di più = più vicina alla camera */
const REST = 1.7;
const PUSHED = 2.15;

function rightHand(pose: PoseName, scale = REST): HandObservation {
  const { image, world } = synthHand(POSES[pose]!, { cx: 0.32, scale });
  return { handedness: 'Right', score: 0.97, image, world };
}

function leftHand(pose: PoseName, scale = REST): HandObservation {
  const cx = 0.68;
  const { image, world } = synthHand(POSES[pose]!, { cx, scale });
  for (let i = 0; i < 21; i++) {
    world[i * 3] = -world[i * 3]!;
    image[i * 3] = 2 * cx - image[i * 3]!;
  }
  return { handedness: 'Left', score: 0.97, image, world };
}

async function rig(offMode: OffHandMode = 'free') {
  const hands = new HandInput(new EventBus<GameEvents>(), handBindingsSchema.parse(bindings), () => poses, () => sequences);
  hands.offHandMode = offMode;
  const src = new FakeSource();
  await hands.start(src);
  let t = 0;
  return {
    hands,
    /** avanza di `ms` a 30 Hz; `make` riceve i ms trascorsi in questo tratto */
    play(ms: number, make: (elapsed: number) => HandObservation[]) {
      const events: InputEvent[] = [];
      const frames: InputFrame[] = [];
      let last = emptyFrame();
      for (let e = 0; e < ms; e += 33) {
        vi.advanceTimersByTime(33);
        t += 33;
        src.next = { t, hands: make(e) };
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

describe('scudo a palmo (mani libere)', () => {
  it('una mano sola: spingi il palmo = scudo, resta alzato finché la tieni avanti', async () => {
    const r = await rig();
    r.play(600, () => [rightHand('open')]);
    const up = r.play(300, () => [rightHand('open', PUSHED)]);
    expect(up.last.shield).toBe(true);
    expect(up.last.shieldMain).toBe(true);
    expect(up.last.shieldOff).toBe(false);
    expect(casts(up.events)).toEqual([]);
    // tenuto a lungo: la base di profondità è ferma, lo scudo non cade da solo
    const hold = r.play(3000, () => [rightHand('open', PUSHED)]);
    expect(hold.frames.every((f) => f.shield)).toBe(true);
  });

  it('dalla parata al lancio: chiudere il pugno abbassa lo scudo e inizia a caricare', async () => {
    const r = await rig();
    r.play(600, () => [rightHand('open')]);
    r.play(300, () => [rightHand('open', PUSHED)]);
    const fist = r.play(300, () => [rightHand('fist', PUSHED)]);
    expect(casts(fist.events)).toEqual(['main:begin']);
    expect(fist.last.shield).toBe(false);
  });

  it('tirare indietro la mano aperta abbassa lo scudo', async () => {
    const r = await rig();
    r.play(600, () => [rightHand('open')]);
    r.play(300, () => [rightHand('open', PUSHED)]);
    const back = r.play(400, () => [rightHand('open', REST)]);
    expect(back.last.shield).toBe(false);
    expect(casts(back.events)).toEqual([]);
  });

  it('avvicinare piano la mano (mirando) non alza lo scudo', async () => {
    const r = await rig();
    r.play(600, () => [rightHand('open')]);
    const drift = r.play(4000, (e) => [rightHand('open', REST + (PUSHED - REST) * (e / 4000))]);
    expect(drift.frames.some((f) => f.shield)).toBe(false);
  });

  it('la mano aperta ferma (posa di mira) non alza mai lo scudo', async () => {
    const r = await rig();
    const idle = r.play(3000, () => [rightHand('open')]);
    expect(idle.frames.some((f) => f.shield)).toBe(false);
  });
});

describe('due mani libere', () => {
  it('la sinistra para mentre la destra lancia', async () => {
    const r = await rig();
    r.play(600, () => [rightHand('open'), leftHand('open')]);
    r.play(300, () => [rightHand('open'), leftHand('open', PUSHED)]);
    const ev = r.play(300, () => [rightHand('pinch'), leftHand('open', PUSHED)]);
    expect(casts(ev.events)).toEqual(['main:begin']);
    expect(ev.last.shieldOff).toBe(true);
    expect(ev.last.shieldMain).toBe(false);
  });

  it('anche la sinistra lancia: pizzico = lancio con la mano "off"', async () => {
    const r = await rig();
    r.play(600, () => [rightHand('open'), leftHand('open')]);
    const ev = r.play(300, () => [rightHand('open'), leftHand('pinch')]);
    expect(casts(ev.events)).toEqual(['off:begin']);
    expect(ev.last.offAim).not.toBeNull();
  });

  it('due palmi spinti = scudo con entrambe le mani, mira a metà', async () => {
    const r = await rig();
    r.play(600, () => [rightHand('open'), leftHand('open')]);
    const both = r.play(300, () => [rightHand('open', PUSHED), leftHand('open', PUSHED)]);
    expect(both.last.shieldMain).toBe(true);
    expect(both.last.shieldOff).toBe(true);
    const mid = (both.last.aim.x + both.last.offAim!.x) / 2;
    expect(both.last.shieldAim.x).toBeCloseTo(mid, 5);
  });

  it('modalità classica: la sinistra para solo a pugno, la spinta della sinistra non conta', async () => {
    const r = await rig('shield');
    r.play(600, () => [rightHand('open'), leftHand('open')]);
    const push = r.play(300, () => [rightHand('open'), leftHand('open', PUSHED)]);
    expect(push.last.shield).toBe(false);
    const fist = r.play(300, () => [rightHand('open'), leftHand('fist')]);
    expect(fist.last.shield).toBe(true);
    expect(fist.last.shieldOff).toBe(true);
    expect(casts(fist.events)).toEqual([]);
  });
});

describe('scudo largo (logica)', () => {
  // un colpo che arriva di lato: viaggia lungo +x verso un giocatore che guarda verso -z
  const fromSide = new THREE.Vector3(1, 0, 0);
  // un colpo da dietro: viaggia verso -z come lo sguardo del giocatore
  const fromBehind = new THREE.Vector3(0, 0, -1);
  const forward = new THREE.Vector3(0, 0, -1);

  it('lo scudo normale non copre i fianchi, quello largo sì', () => {
    const s = new ShieldSystem();
    s.fixedUpdate(0.02, true, forward, false);
    expect(s.blocks(fromSide)).toBe(false);
    s.fixedUpdate(0.02, true, forward, true);
    expect(s.wide).toBe(true);
    expect(s.blocks(fromSide)).toBe(true);
    // la schiena resta scoperta anche con lo scudo largo
    expect(s.blocks(fromBehind)).toBe(false);
  });

  it('lo scudo largo consuma più stamina', () => {
    const a = new ShieldSystem();
    const b = new ShieldSystem();
    for (let i = 0; i < 50; i++) {
      a.fixedUpdate(0.02, true, forward, false);
      b.fixedUpdate(0.02, true, forward, true);
    }
    expect(b.stamina).toBeLessThan(a.stamina);
  });
});
