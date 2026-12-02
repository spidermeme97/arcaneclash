// Corpo a corpo con le mani: il "jab" = pugno chiuso spinto di scatto verso la webcam.
// Emette "gesture.jab" → intento { type: 'gesture', id: 'jab' } che il sistema del corpo a corpo trasforma
// in un colpo. Il gameplay non vede mai i landmark.
//
// Da non confondere con la Spinta (content/gestures/motions.ts): lì il pugno SI APRE andando avanti;
// nel jab il pugno resta chiuso per tutto lo scatto. E con lo Strappo, che è il pugno tirato indietro.
// La soglia è più alta di quella della Spinta (la mano che mira si avvicina spesso un po' alla camera):
// si regola dal pannello debug insieme a `thrustRate`.
import { defineSequence, type SequenceContext } from '../../src/sdk';

/** quanto più veloce della Spinta dev'essere il jab (multiplo di params.thrustRate) */
export const JAB_RATE_K = 1.3;
/** pugno tenuto almeno così (ms) prima dello scatto: una mano che si chiude andando avanti non è un jab */
export const JAB_FIST_MS = 90;
/** lo scatto deve durare almeno così (ms) */
export const JAB_MIN_MS = 45;

const engaged = (c: SequenceContext) => c.stateOf('engage') === 'engaged';
/** la mano non sta facendo altro: scudo a palmo, ruota, Strappo */
const free = (c: SequenceContext) =>
  c.stateOf('guard') !== 'up' && c.stateOf('radial') === 'idle' && c.stateOf('pull') !== 'pulling' && c.stateOf('pull') !== 'fired';
const rate = (c: SequenceContext) => c.params.thrustRate * JAB_RATE_K;

export const jab = defineSequence({
  id: 'jab',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'punching',
          when: (c) => engaged(c) && free(c) && c.heldMs('fist') >= JAB_FIST_MS && !!c.features && c.features.depthRate > rate(c),
        },
      ],
    },
    punching: {
      on: [
        { to: 'idle', when: (c) => !c.pose('fist') || !c.features || c.features.depthRate < rate(c) * 0.5 },
        { to: 'fired', when: (c) => c.inStateMs >= JAB_MIN_MS },
      ],
    },
    // dopo il colpo si aspetta che lo scatto finisca: un solo jab per spinta
    fired: {
      enter: 'gesture.jab',
      on: [
        { to: 'idle', when: (c) => c.inStateMs > 200 && (!c.features || c.features.depthRate < c.params.thrustRate * 0.4) },
        { to: 'idle', when: (c) => c.lostMs > 300 || (c.present && !c.pose('fist')) },
      ],
    },
  },
});

export default [jab];
