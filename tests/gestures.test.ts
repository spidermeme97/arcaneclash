import { describe, expect, it } from 'vitest';
import { computeFeatures, DEFAULT_CALIBRATION } from '../src/systems/gestures/features';
import { OneEuroFilter } from '../src/systems/gestures/oneEuro';
import { PoseTracker, SequenceRunner, DEFAULT_POSE_PARAMS } from '../src/systems/gestures/recognizers';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import { POSES, synthHand } from './helpers/synthHand';

const feat = (name: keyof typeof POSES, cx = 0.5, cy?: number) => {
  const { image, world } = synthHand(POSES[name]!, { cx, cy });
  return computeFeatures(image, world, 'Right', 0.97, { aspect: 4 / 3, calibration: DEFAULT_CALIBRATION, cursorPoint: 'palm', extendedThreshold: DEFAULT_POSE_PARAMS.extended });
};

/** Mantiene una posa per `ms` e ritorna le pose attive alla fine. */
function holdPose(name: keyof typeof POSES, ms = 300): string[] {
  const tracker = new PoseTracker(() => poses);
  const f = feat(name);
  for (let t = 0; t <= ms; t += 33) tracker.update(f, t);
  return Object.entries(tracker.active).filter(([, v]) => v).map(([k]) => k);
}

describe('feature delle dita', () => {
  it('mano aperta: 4 dita distese, pollice aperto, niente pizzico', () => {
    const f = feat('open');
    expect(f.fingersUp).toBe(4);
    expect(f.extension[0]).toBeGreaterThan(0.9);
    expect(f.pinchRatio).toBeGreaterThan(DEFAULT_POSE_PARAMS.pinchOpen);
  });

  it('pugno: nessun dito disteso', () => {
    expect(feat('fist').fingersUp).toBe(0);
  });

  it('pizzico: rapporto sotto la soglia', () => {
    expect(feat('pinch').pinchRatio).toBeLessThan(DEFAULT_POSE_PARAMS.pinchClose);
  });

  it('il cursore segue il palmo ed è specchiato', () => {
    const left = feat('open', 0.3);
    const right = feat('open', 0.7);
    // nell'immagine non specchiata la mano a x=0.3 è a destra per il giocatore
    expect(left.cursor.x).toBeGreaterThan(right.cursor.x);
  });
});

describe('pose statiche', () => {
  it.each([
    ['open', 'open-palm'],
    ['fist', 'fist'],
    ['point', 'point'],
    ['victory', 'victory'],
    ['pinch', 'pinch'],
  ] as const)('%s → %s', (synth, pose) => {
    expect(holdPose(synth)).toContain(pose);
  });

  it('le pose di forma sono mutuamente esclusive', () => {
    const active = holdPose('point');
    expect(active).not.toContain('open-palm');
    expect(active).not.toContain('fist');
  });

  it('isteresi temporale: una posa breve (< enterMs) non si attiva', () => {
    const tracker = new PoseTracker(() => poses);
    tracker.update(feat('fist'), 0);
    tracker.update(feat('fist'), 30);
    tracker.update(feat('open'), 60);
    expect(tracker.active['fist']).toBe(false);
  });
});

describe('filtro One Euro', () => {
  it('riduce il tremolio di un segnale fermo', () => {
    const f = new OneEuroFilter({ minCutoff: 1, beta: 0.01, dCutoff: 1 });
    let raw = 0;
    let filt = 0;
    let prevF = 0.5;
    let prevR = 0.5;
    for (let i = 0; i < 200; i++) {
      const v = 0.5 + (Math.sin(i * 12.9898) * 43758.5453 % 1) * 0.01;
      const out = f.filter(v, 1 / 30);
      raw += Math.abs(v - prevR);
      filt += Math.abs(out - prevF);
      prevR = v;
      prevF = out;
    }
    expect(filt).toBeLessThan(raw * 0.5);
  });
});

describe('sequenze', () => {
  /** Simula pose nel tempo e raccoglie gli eventi delle sequenze di contenuto. */
  function run(script: Array<[keyof typeof POSES | 'none', number, number?]>, keep: (e: string) => boolean = (e) => !e.startsWith('shield.')): string[] {
    const tracker = new PoseTracker(() => poses);
    const runners = sequences.map((d) => new SequenceRunner(d, 0));
    const events: string[] = [];
    let t = 0;
    let lastSeen = 0;
    for (const [name, ms, cy] of script) {
      const f = name === 'none' ? null : feat(name, 0.5, cy);
      for (let k = 0; k < ms; k += 33, t += 33) {
        if (f) lastSeen = t;
        tracker.update(f, t);
        const base = {
          now: t,
          present: !!f,
          lostMs: f ? 0 : t - lastSeen,
          pose: (id: string) => tracker.active[id] ?? false,
          heldMs: (id: string) => tracker.heldMs(id, t),
          features: f,
          stateOf: (id: string) => runners.find((r) => r.def.id === id)?.state ?? 'idle',
          params: tracker.params,
        };
        const out: string[] = [];
        for (const r of runners) r.update(base, out);
        events.push(...out.filter((e) => !e.endsWith('.hold') && e !== 'radial.update' && keep(e)));
      }
    }
    return events;
  }

  it('aggancio con mano aperta, poi pizzico = lancio', () => {
    const ev = run([['open', 600], ['pinch', 300], ['open', 300]]);
    expect(ev).toEqual(['engaged', 'trigger.begin', 'trigger.release']);
  });

  it('senza aggancio il pizzico non lancia (anti "Midas touch")', () => {
    expect(run([['pinch', 600], ['fist', 300]])).toEqual([]);
  });

  it('aggancio anche con le dita che "sfarfallano" (poca luce, pochi fps)', () => {
    // a 7,5 fps ogni fotogramma dura ~135 ms: metà dei fotogrammi vede solo tre dita distese
    const ev = run([['open', 135], ['three', 135], ['open', 135], ['three', 135], ['open', 135]]);
    expect(ev[0]).toBe('engaged');
  });

  it('pugno tenuto e mano riaperta = carica e rilascio', () => {
    const ev = run([['open', 500], ['fist', 800], ['open', 200]]);
    expect(ev).toEqual(['engaged', 'trigger.begin', 'trigger.release']);
  });

  it('segno V apre la ruota, cambiare posa conferma', () => {
    const ev = run([['open', 500], ['victory', 600], ['open', 300]]);
    expect(ev).toEqual(['engaged', 'radial.open', 'radial.confirm']);
  });

  it('mano persa durante il lancio = annulla, e poi sgancio', () => {
    const ev = run([['open', 500], ['fist', 300], ['none', 1500]]);
    expect(ev).toEqual(['engaged', 'trigger.begin', 'trigger.cancel', 'disengaged']);
  });

  it('scudo: pugno tenuto = scudo alzato, mano riaperta = abbassato', () => {
    const ev = run([['open', 500], ['fist', 600], ['open', 300]], (e) => e.startsWith('shield.') || e === 'engaged');
    expect(ev).toEqual(['engaged', 'shield.begin', 'shield.end']);
  });

  it('abbassare la mano sotto la scatola sgancia il controllo (braccio a riposo)', () => {
    // cy = 1.0: il palmo è molto sotto la scatola di interazione di default
    const ev = run([['open', 500], ['open', 300, 1.0], ['fist', 900, 1.0]]);
    expect(ev).toEqual(['engaged', 'disengaged']);
  });

  it('a mano abbassata il pugno non lancia', () => {
    const ev = run([['open', 500], ['fist', 1200, 1.0]]);
    expect(ev).not.toContain('trigger.begin');
  });

  it('confermare la ruota col pugno non fa partire un lancio', () => {
    const ev = run([['open', 500], ['victory', 600], ['fist', 600]]);
    expect(ev).toEqual(['engaged', 'radial.open', 'radial.confirm']);
  });

  it('dopo la ruota, riaprire la mano riabilita il lancio', () => {
    const ev = run([['open', 500], ['victory', 600], ['fist', 400], ['open', 500], ['pinch', 200], ['open', 200]]);
    expect(ev).toEqual(['engaged', 'radial.open', 'radial.confirm', 'trigger.begin', 'trigger.release']);
  });
});
