// Segni originali dell'Intonazione: pose a UNA mano, robuste per il tracker (dita ben separate, niente dita
// intrecciate né ombre di animali) e diverse da tutte le pose che già fanno qualcosa: mano aperta (mira),
// pugno e pizzico (lancio), indice (rune), V (ruota), tre dita (corsa).
//
//  · Sigillo Corna   — indice e mignolo distesi, medio e anulare piegati.
//  · Sigillo Onda    — pollice e mignolo distesi, indice, medio e anulare piegati.
//  · Sigillo Lastra  — mano aperta e orizzontale (palmo in su o in giù), come un vassoio.
//  · Sigillo Radice  — mano aperta con le dita verso il basso.
//
// Ogni segno ha isteresi (soglie e tempi diversi in entrata e in uscita) e si conta solo se tenuto fermo
// per SIGN_HOLD_MS. La sequenza di ogni segno emette "gesture.sign-<id>" quando il segno compare e
// "gesture.sign-release" quando la mano lo lascia: il sistema dell'Intonazione (src/gameplay/chant)
// ascolta solo questi intenti.
import { definePose, defineSequence, type HandFeatures, type PoseParams, type SequenceContext } from '../../src/sdk';

/** tenuta minima (ms) di un segno, dopo l'entrata della posa */
const SIGN_HOLD_MS = 200;
/** sopra questa velocità (mani al secondo) la mano si sta muovendo: è un gesto di movimento, non un segno */
const SIGN_MAX_SPEED = 1.2;

const ext = (v: number, p: PoseParams, was: boolean): boolean => v > (was ? p.folded + 0.05 : p.extended);
const fold = (v: number, p: PoseParams, was: boolean): boolean => v < (was ? p.extended - 0.05 : p.folded);
/** pollice e indice ben separati: nessun segno deve sembrare un pizzico (che lancia) */
const apart = (f: HandFeatures, p: PoseParams, was: boolean): boolean => f.pinchRatio > (was ? p.pinchClose + 0.05 : p.pinchOpen);
const allLong = (f: HandFeatures, p: PoseParams, was: boolean): boolean =>
  ext(f.extension[1], p, was) && ext(f.extension[2], p, was) && ext(f.extension[3], p, was) && ext(f.extension[4], p, was);

export const horns = definePose({
  id: 'sign-horns',
  exclusiveGroup: 'sign',
  priority: 2,
  enterMs: 120,
  exitMs: 120,
  test: (f, p, was) =>
    ext(f.extension[1], p, was) && fold(f.extension[2], p, was) && fold(f.extension[3], p, was) && ext(f.extension[4], p, was) && apart(f, p, was),
});

/** il pollice disteso si misura due volte: lontano dall'indice (estensione) e dalla sua punta (niente pizzico) */
export const wave = definePose({
  id: 'sign-wave',
  exclusiveGroup: 'sign',
  priority: 2,
  enterMs: 120,
  exitMs: 120,
  test: (f, p, was) =>
    f.extension[0] > (was ? 1.04 : 1.1) &&
    fold(f.extension[1], p, was) && fold(f.extension[2], p, was) && fold(f.extension[3], p, was) && ext(f.extension[4], p, was) &&
    apart(f, p, was),
});

/** mano orizzontale: la normale del palmo guarda in su o in giù (il segno non dipende da quale mano è) */
export const slab = definePose({
  id: 'sign-slab',
  exclusiveGroup: 'sign',
  priority: 1,
  enterMs: 150,
  exitMs: 150,
  test: (f, p, was) => allLong(f, p, was) && apart(f, p, was) && Math.abs(f.palmUp) > (was ? 0.45 : 0.6),
});

/**
 * Dita in giù: la punta dell'indice sta sotto il centro del palmo nell'immagine (y cresce verso il basso).
 * Con la mano dritta la punta sta ~1,1 "mani" sopra il palmo, di lato ~0,3: la soglia separa bene i casi.
 */
export const root = definePose({
  id: 'sign-root',
  exclusiveGroup: 'sign',
  priority: 1,
  enterMs: 150,
  exitMs: 150,
  test: (f, p, was) => allLong(f, p, was) && apart(f, p, was) && f.indexTip.y - f.palm.y > (was ? 0.05 : 0.08),
});

const still = (c: SequenceContext): boolean => !!c.features && Math.hypot(c.features.vel.x, c.features.vel.y) < SIGN_MAX_SPEED;
/** la mano è agganciata e non sta facendo altro (lancio, scudo a palmo, ruota, corsa) */
const free = (c: SequenceContext): boolean =>
  c.stateOf('engage') === 'engaged' &&
  c.stateOf('trigger') === 'idle' &&
  c.stateOf('guard') !== 'up' &&
  c.stateOf('radial') === 'idle' &&
  c.stateOf('run') !== 'running';

/** Sequenza di un segno: compare (tenuto fermo) → "gesture.sign-<id>"; la mano lo lascia → "gesture.sign-release". */
function signSequence(id: string) {
  const pose = `sign-${id}`;
  return defineSequence({
    id: pose,
    initial: 'idle',
    states: {
      idle: { on: [{ to: 'shown', when: (c) => c.present && free(c) && still(c) && c.heldMs(pose) >= SIGN_HOLD_MS }] },
      shown: {
        enter: `gesture.${pose}`,
        on: [
          // tolleranza: un fotogramma perso non rilascia il segno
          { to: 'released', when: (c) => (c.present && !c.pose(pose)) || c.lostMs > 300 },
        ],
      },
      released: { enter: 'gesture.sign-release', on: [{ to: 'idle', when: () => true }] },
    },
  });
}

export const hornsSign = signSequence('horns');
export const waveSign = signSequence('wave');
export const slabSign = signSequence('slab');
export const rootSign = signSequence('root');

/** id dei segni (per il HUD e i test) */
export const SIGN_IDS = ['horns', 'wave', 'slab', 'root'] as const;

export default [horns, wave, slab, root, hornsSign, waveSign, slabSign, rootSign];
