// Segni dell'Intonazione (content/gestures/signs.ts) con mani sintetiche: ogni segno si riconosce,
// non si confonde con le pose che già fanno qualcosa e la sua sequenza emette gli intenti giusti.
import { describe, expect, it } from 'vitest';
import { computeFeatures, DEFAULT_CALIBRATION, type HandFeatures } from '../src/systems/gestures/features';
import { DEFAULT_POSE_PARAMS, PoseTracker, SequenceRunner } from '../src/systems/gestures/recognizers';
import poses from '../content/gestures/poses';
import sequences from '../content/gestures/sequences';
import motions from '../content/gestures/motions';
import locomotion from '../content/gestures/locomotion';
import runes from '../content/gestures/runes';
import signs, { SIGN_IDS } from '../content/gestures/signs';
import { POSES, SIGN_POSES, synthHand, synthHandRotated } from './helpers/synthHand';
import type { PoseDefinition, SequenceDefinition } from '../src/sdk';

const allPoses = [...poses, ...signs.filter((g): g is PoseDefinition => !('states' in g))];
// stesso ordine del gioco (ordine alfabetico dei file di content/gestures)
const allSequences = [...locomotion, ...motions, ...runes, ...sequences, ...signs.filter((g): g is SequenceDefinition => 'states' in g)];

const opts = { aspect: 4 / 3, calibration: DEFAULT_CALIBRATION, cursorPoint: 'palm' as const, extendedThreshold: DEFAULT_POSE_PARAMS.extended };
const feats = (h: { image: Float32Array; world: Float32Array }): HandFeatures => computeFeatures(h.image, h.world, 'Right', 0.97, opts);

/** le mani sintetiche di ogni segno */
const SIGN_HANDS: Record<(typeof SIGN_IDS)[number], () => HandFeatures> = {
  horns: () => feats(synthHand(SIGN_POSES.horns!)),
  wave: () => feats(synthHand(SIGN_POSES.shaka!)),
  // palmo in su (o in giù: il segno vale con tutte e due)
  slab: () => feats(synthHandRotated(POSES.open!, { rx: -80 })),
  root: () => feats(synthHandRotated(POSES.open!, { rz: 180 })),
};

function activeAfter(f: HandFeatures, ms = 400): string[] {
  const tracker = new PoseTracker(() => allPoses);
  for (let t = 0; t <= ms; t += 33) tracker.update(f, t);
  return Object.entries(tracker.active).filter(([, v]) => v).map(([k]) => k);
}

/** Simula fotogrammi (features o null = mano persa) e raccoglie gli intenti "gesture.*" e l'aggancio. */
function run(script: Array<[HandFeatures | null, number]>): string[] {
  const tracker = new PoseTracker(() => allPoses);
  const runners = allSequences.map((d) => new SequenceRunner(d, 0));
  const out: string[] = [];
  const events: string[] = [];
  let t = 0;
  let lastSeen = 0;
  for (const [f, ms] of script) {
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
      out.length = 0;
      for (const r of runners) r.update(base, out);
      for (const e of out) if (e.startsWith('gesture.') || e === 'engaged' || e.startsWith('trigger.') || e === 'radial.open' || e === 'rune.begin') events.push(e);
    }
  }
  return events;
}

const open = () => feats(synthHand(POSES.open!));
const SHAPES = ['fist', 'pinch', 'point', 'victory', 'three'];

describe('segni: pose', () => {
  it.each(SIGN_IDS)('%s si riconosce e non attiva pose di lancio, ruota, rune o corsa', (id) => {
    const active = activeAfter(SIGN_HANDS[id]());
    expect(active).toContain(`sign-${id}`);
    for (const s of SHAPES) expect(active).not.toContain(s);
    // un solo segno alla volta
    expect(active.filter((a) => a.startsWith('sign-'))).toHaveLength(1);
  });

  it.each(['open', 'fist', 'point', 'victory', 'three', 'pinch'] as const)('la posa esistente "%s" non è un segno', (name) => {
    const active = activeAfter(feats(synthHand(POSES[name]!)));
    expect(active.filter((a) => a.startsWith('sign-'))).toEqual([]);
  });

  it('solo il mignolo (pollice ripiegato) non è un segno', () => {
    expect(activeAfter(feats(synthHand(SIGN_POSES.pinkyOnly!))).filter((a) => a.startsWith('sign-'))).toEqual([]);
  });

  it('mano aperta di lato (dita orizzontali) non è Radice', () => {
    expect(activeAfter(feats(synthHandRotated(POSES.open!, { rz: 90 })))).not.toContain('sign-root');
  });

  it('isteresi: un segno troppo breve non si attiva', () => {
    const tracker = new PoseTracker(() => allPoses);
    const f = SIGN_HANDS.horns();
    tracker.update(f, 0);
    tracker.update(f, 66);
    tracker.update(open(), 99);
    expect(tracker.active['sign-horns']).toBe(false);
  });

  it('isteresi: un fotogramma storto non fa cadere il segno', () => {
    const tracker = new PoseTracker(() => allPoses);
    const f = SIGN_HANDS.wave();
    for (let t = 0; t <= 300; t += 33) tracker.update(f, t);
    tracker.update(open(), 333);
    expect(tracker.active['sign-wave']).toBe(true);
  });
});

describe('segni: sequenze → intenti', () => {
  it.each(SIGN_IDS)('%s tenuto emette gesture.sign-%s, rilasciato gesture.sign-release', (id) => {
    const ev = run([[open(), 500], [SIGN_HANDS[id](), 600], [open(), 300]]);
    expect(ev).toEqual(['engaged', `gesture.sign-${id}`, 'gesture.sign-release']);
  });

  it('senza aggancio i segni non contano', () => {
    expect(run([[SIGN_HANDS.horns(), 800]])).toEqual([]);
  });

  it('un segno tenuto meno della durata minima non emette niente', () => {
    const ev = run([[open(), 500], [SIGN_HANDS.horns(), 200], [open(), 300]]);
    expect(ev).toEqual(['engaged']);
  });

  it('con la mano in movimento non è un segno (è un gesto di movimento)', () => {
    const moving = { ...SIGN_HANDS.slab(), vel: { x: 0, y: 2.5 } };
    const ev = run([[open(), 500], [moving, 600]]);
    expect(ev.filter((e) => e.startsWith('gesture.sign'))).toEqual([]);
  });

  it('una catena di tre segni emette tre intenti in ordine', () => {
    const ev = run([[open(), 500], [SIGN_HANDS.horns(), 450], [SIGN_HANDS.wave(), 450], [SIGN_HANDS.root(), 450], [open(), 200]]);
    expect(ev.filter((e) => e.startsWith('gesture.sign-') && e !== 'gesture.sign-release')).toEqual(['gesture.sign-horns', 'gesture.sign-wave', 'gesture.sign-root']);
    // nessun lancio, ruota o runa per sbaglio
    expect(ev.some((e) => e.startsWith('trigger.') || e === 'radial.open' || e === 'rune.begin')).toBe(false);
  });
});
