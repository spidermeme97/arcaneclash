// Segni del Santuario e del Cerchio Minimo. Emettono "gesture.domain" e "gesture.minimal-circle":
// HandInput li trasforma negli intenti { type: 'gesture', id } che il servizio S.domains ascolta.
//
// Segni pensati per la webcam (niente dita intrecciate, niente pose nascoste):
//  · Santuario: le due mani a palme unite davanti al petto (ogni mano si vede "di taglio", dita in su)
//    tenute ferme ~0,35 s, poi aperte di scatto verso l'esterno girando i palmi verso lo schermo.
//    Ogni mano ha la sua copia della sequenza: basta che una delle due venga riconosciuta (quando i palmi si
//    toccano il tracker spesso ne perde una); il gioco conta il segno una volta sola.
//  · Cerchio Minimo: mano aperta a coppa, palmo in su, tenuta ferma ~0,5 s.
import { defineSequence, type SequenceContext } from '../../src/sdk';

/** velocità (mani al secondo) sotto cui la mano è "ferma" e sopra cui l'apertura è "di scatto" */
const STILL = 1.2;
const SNAP = 1.6;
const JOIN_MS = 350;
const CUP_MS = 500;

const engaged = (c: SequenceContext) => c.stateOf('engage') === 'engaged';
/** la mano non sta caricando, parando o scegliendo dalla ruota */
const free = (c: SequenceContext) => c.stateOf('trigger') === 'idle' && c.stateOf('guard') !== 'up' && c.stateOf('radial') === 'idle';
const open = (c: SequenceContext) => !!c.features && c.features.fingersUp >= 3 && !c.pose('fist') && !c.pose('pinch');
const still = (c: SequenceContext) => !!c.features && Math.abs(c.features.vel.x) < STILL && Math.abs(c.features.vel.y) < STILL;
/** palmo di taglio con le dita in su: com'è ogni mano quando i palmi sono uniti */
const joinedPalm = (c: SequenceContext) =>
  open(c) && Math.abs(c.features!.palmFacing) < 0.45 && Math.abs(c.features!.palmUp) < 0.5;
/** velocità verso l'esterno: la destra va a destra, la sinistra a sinistra (immagine specchiata) */
const outward = (c: SequenceContext) => (!c.features ? 0 : c.features.handedness === 'Right' ? c.features.vel.x : -c.features.vel.x);
const snapOpen = (c: SequenceContext) => c.present && open(c) && outward(c) > SNAP;

export const domainSign = defineSequence({
  id: 'domain-sign',
  initial: 'idle',
  states: {
    idle: { on: [{ to: 'joining', when: (c) => engaged(c) && free(c) && joinedPalm(c) && still(c) }] },
    joining: {
      on: [
        { to: 'idle', when: (c) => c.lostMs > 500 || (c.present && (!joinedPalm(c) || !still(c))) },
        { to: 'joined', when: (c) => c.inStateMs >= JOIN_MS },
      ],
    },
    joined: {
      on: [
        { to: 'fired', when: snapOpen },
        // il palmo comincia a girarsi prima dello scatto: si aspetta un attimo
        { to: 'parting', when: (c) => c.present && !joinedPalm(c) },
        // con le mani unite il tracker perde facilmente una mano: tolleranza larga
        { to: 'idle', when: (c) => c.lostMs > 800 },
      ],
    },
    parting: {
      on: [
        { to: 'fired', when: snapOpen },
        { to: 'joined', when: (c) => joinedPalm(c) && still(c) },
        { to: 'idle', when: (c) => c.inStateMs > 350 || c.pose('fist') || c.pose('pinch') },
      ],
    },
    fired: { enter: 'gesture.domain', on: [{ to: 'idle', when: (c) => c.inStateMs > 800 }] },
  },
});

/** palmo in su, mano aperta a coppa */
const cupped = (c: SequenceContext) => open(c) && c.features!.palmUp > 0.6;

export const minimalCircleSign = defineSequence({
  id: 'minimal-circle-sign',
  initial: 'idle',
  states: {
    idle: { on: [{ to: 'cupping', when: (c) => engaged(c) && free(c) && cupped(c) && still(c) }] },
    cupping: {
      on: [
        { to: 'idle', when: (c) => c.lostMs > 300 || (c.present && (!open(c) || c.features!.palmUp < 0.45 || !still(c))) },
        { to: 'fired', when: (c) => c.inStateMs >= CUP_MS },
      ],
    },
    // si riarma solo dopo aver girato la mano: tenere la coppa non riapre il cerchio a ripetizione
    fired: {
      enter: 'gesture.minimal-circle',
      on: [{ to: 'idle', when: (c) => (c.present && !!c.features && c.features.palmUp < 0.3) || c.lostMs > 500 }],
    },
  },
});

export default [domainSign, minimalCircleSign];
