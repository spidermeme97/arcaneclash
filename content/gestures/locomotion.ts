// Movimento con le mani: tre dita alzate = corri in avanti (sposta la mano ai bordi per girare);
// mentre corri, uno scatto veloce della mano di lato = scatto laterale, verso il basso = scivolata.
// Emettono "run.*" e "motion.dash-*"/"motion.slide"; HandInput li trasforma in movimento e intenti { type: 'dash' }.
import { defineSequence, type SequenceContext } from '../../src/sdk';

const engaged = (c: SequenceContext) => c.stateOf('engage') === 'engaged';
/** velocità minima (mani al secondo) di uno scatto mentre corri */
const DASH_SPEED = 2.4;

export const run = defineSequence({
  id: 'run',
  initial: 'idle',
  states: {
    idle: { on: [{ to: 'running', when: (c) => engaged(c) && c.stateOf('radial') === 'idle' && c.heldMs('three') >= 150 }] },
    running: {
      enter: 'run.begin',
      frame: 'run.hold',
      // tolleranza: un frame perso o una posa incerta per un attimo non fermano la corsa
      on: [{ to: 'idle', when: (c) => (c.present && !c.pose('three') && c.inStateMs > 150) || c.lostMs > 300 }],
    },
  },
});

/** Scatto mentre corri: la mano a tre dita fa un movimento secco di lato (scatto) o in giù (scivolata). */
export const dash = defineSequence({
  id: 'dash',
  initial: 'idle',
  states: {
    idle: {
      on: [
        { to: 'left', when: (c) => c.stateOf('run') === 'running' && !!c.features && c.features.vel.x < -DASH_SPEED },
        { to: 'right', when: (c) => c.stateOf('run') === 'running' && !!c.features && c.features.vel.x > DASH_SPEED },
        { to: 'down', when: (c) => c.stateOf('run') === 'running' && !!c.features && c.features.vel.y < -DASH_SPEED },
      ],
    },
    left: {
      on: [
        { to: 'fired-left', when: (c) => c.inStateMs >= 70 && !!c.features && c.features.vel.x < -DASH_SPEED * 0.6 },
        { to: 'idle', when: (c) => !c.features || c.features.vel.x > -DASH_SPEED * 0.6 },
      ],
    },
    right: {
      on: [
        { to: 'fired-right', when: (c) => c.inStateMs >= 70 && !!c.features && c.features.vel.x > DASH_SPEED * 0.6 },
        { to: 'idle', when: (c) => !c.features || c.features.vel.x < DASH_SPEED * 0.6 },
      ],
    },
    down: {
      on: [
        { to: 'fired-down', when: (c) => c.inStateMs >= 70 && !!c.features && c.features.vel.y < -DASH_SPEED * 0.6 },
        { to: 'idle', when: (c) => !c.features || c.features.vel.y > -DASH_SPEED * 0.6 },
      ],
    },
    'fired-left': { enter: 'motion.dash-left', on: [{ to: 'idle', when: (c) => c.inStateMs > 600 }] },
    'fired-right': { enter: 'motion.dash-right', on: [{ to: 'idle', when: (c) => c.inStateMs > 600 }] },
    'fired-down': { enter: 'motion.slide', on: [{ to: 'idle', when: (c) => c.inStateMs > 600 }] },
  },
});

export default [run, dash];
