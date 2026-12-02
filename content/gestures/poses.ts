// Pose statiche della mano. Le soglie (p.*) si regolano live dal pannello debug (tasto \).
// Per aggiungere una posa: esporta un altro definePose e registralo in content/index.ts.
import { definePose } from '../../src/sdk';

const ext = (v: number, p: { extended: number; folded: number }, was: boolean): boolean => v > (was ? p.folded + 0.05 : p.extended);
const fold = (v: number, p: { extended: number; folded: number }, was: boolean) => v < (was ? p.extended - 0.05 : p.folded);
type Ext = readonly [number, number, number, number, number];
/** le quattro dita lunghe (indice → mignolo) soddisfano tutte il test (senza allocare) */
const allFingers = (e: Ext, p: { extended: number; folded: number }, was: boolean, test: typeof ext) =>
  test(e[1], p, was) && test(e[2], p, was) && test(e[3], p, was) && test(e[4], p, was);

export const openPalm = definePose({
  id: 'open-palm',
  exclusiveGroup: 'shape',
  priority: 0,
  enterMs: 80,
  exitMs: 80,
  test: (f, p, was) =>
    allFingers(f.extension, p, was, ext) && f.extension[0] > 0.9 && f.pinchRatio > p.pinchOpen,
});

/**
 * Mano alzata e "abbastanza" aperta (almeno 3 dita lunghe distese, niente pizzico): serve solo ad agganciare.
 * Più tollerante della mano aperta: al buio e a pochi fps le dita "sfarfallano" e un fotogramma storto
 * non deve azzerare l'aggancio (esce solo dopo 250 ms di fila).
 */
export const handUp = definePose({
  id: 'hand-up',
  enterMs: 0,
  exitMs: 250,
  test: (f, p, was) => {
    // un pizzico non aggancia (anti "Midas touch"): pollice e indice devono essere separati
    if (f.pinchRatio <= p.pinchOpen) return false;
    let n = 0;
    for (let i = 1; i < 5; i++) if (ext(f.extension[i]!, p, was)) n++;
    return n >= 3;
  },
});

export const fist = definePose({
  id: 'fist',
  exclusiveGroup: 'shape',
  priority: 3,
  enterMs: 70,
  exitMs: 60,
  // per uscire basta che le dita si riaprano DI TANTO rispetto a un attimo prima, anche se restano sotto la
  // soglia assoluta (mano vista male, calibrazione storta): così il rilascio non si perde. La stessa condizione
  // vale in entrata: una mano che si sta riaprendo a metà non "riprende" il pugno (niente doppio lancio).
  test: (f, p, was) => allFingers(f.extension, p, was, fold) && f.openRise < p.fistRelease,
});

export const point = definePose({
  id: 'point',
  exclusiveGroup: 'shape',
  priority: 1,
  enterMs: 100,
  exitMs: 80,
  test: (f, p, was) =>
    ext(f.extension[1], p, was) && fold(f.extension[2], p, was) && fold(f.extension[3], p, was) && fold(f.extension[4], p, was),
});

export const victory = definePose({
  id: 'victory',
  exclusiveGroup: 'shape',
  priority: 2,
  enterMs: 120,
  exitMs: 90,
  test: (f, p, was) =>
    ext(f.extension[1], p, was) && ext(f.extension[2], p, was) && fold(f.extension[3], p, was) && fold(f.extension[4], p, was),
});

/** Tre dita alzate (indice, medio, anulare; mignolo piegato) = corri. Il pollice non conta. */
export const three = definePose({
  id: 'three',
  exclusiveGroup: 'shape',
  priority: 2,
  enterMs: 120,
  exitMs: 120,
  test: (f, p, was) =>
    ext(f.extension[1], p, was) && ext(f.extension[2], p, was) && ext(f.extension[3], p, was) && fold(f.extension[4], p, was),
});

/** Il pizzico è indipendente dalla forma della mano (soglia di entrata ≠ uscita). */
export const pinch = definePose({
  id: 'pinch',
  enterMs: 40,
  exitMs: 60,
  // uscita: sopra la soglia aperta OPPURE pollice e indice si sono allontanati molto dal minimo recente
  // (in entrata la risalita è ~0, perché chiudendo il minimo scende insieme al valore)
  test: (f, p, was) => f.pinchRatio < (was ? p.pinchOpen : p.pinchClose) && f.pinchRise < p.pinchRelease,
});

/**
 * Spinta del palmo (scudo): mano aperta spinta verso la camera rispetto a dove sta di solito.
 * La mano aperta "normale" (quella che mira) non basta: serve lo scatto in avanti.
 * Una volta alzato resta su finché la mano resta aperta e avanti; chiudere il pugno o tirare indietro lo abbassa.
 */
export const palmPush = definePose({
  id: 'palm-push',
  enterMs: 50,
  exitMs: 110,
  holdsDepthBase: true,
  test: (f, p, was) =>
    was
      ? f.fingersUp >= 3 && f.pinchRatio > p.pinchClose && f.depthRel > p.pushOut
      : allFingers(f.extension, p, false, ext) && f.pinchRatio > p.pinchOpen && f.depthRel > p.pushIn,
});

export default [openPalm, handUp, fist, point, victory, three, pinch, palmPush];
