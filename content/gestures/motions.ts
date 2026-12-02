// Gesti di movimento: una posa di partenza netta + uno scatto misurato in "mani al secondo".
// Ogni gesto emette "motion.<id>"; HandInput lo trasforma nell'intento { type: 'gesture' } e
// l'incantesimo con `gesture: '<id>'` parte subito, senza sceglierlo dalla ruota.
//
// Regole anti-errore (vedi docs): ogni gesto parte da una posa che NON si usa per mirare
// (pugno tenuto, palmo in su, mano di taglio) e chiede una velocità minima per un tempo minimo.
// Questo file viene caricato prima di sequences.ts (ordine alfabetico): il "grilletto" vede
// nello stesso frame se una Spinta o uno Strappo hanno preso il posto del lancio normale.
import { defineSequence, type SequenceContext } from '../../src/sdk';

const engaged = (c: SequenceContext) => c.stateOf('engage') === 'engaged';
/**
 * la mano non sta facendo altro (scudo a palmo, ruota). Lo scudo classico a pugno non conta:
 * la sua sequenza gira su ogni pugno, ma vale solo per la mano libera in modalità classica, che ignora i gesti.
 */
const free = (c: SequenceContext) => c.stateOf('guard') !== 'up' && c.stateOf('radial') === 'idle';
const handOpen = (c: SequenceContext) => !!c.features && c.features.fingersUp >= 3 && !c.pose('fist') && !c.pose('pinch');

/**
 * Spinta: pugno tenuto, poi la mano si apre di scatto andando verso la camera.
 * Se all'apertura non c'è lo scatto entro 120 ms, è un normale rilascio del grilletto.
 */
export const thrust = defineSequence({
  id: 'thrust',
  initial: 'idle',
  states: {
    idle: { on: [{ to: 'armed', when: (c) => engaged(c) && free(c) && c.heldMs('fist') >= 150 }] },
    armed: {
      on: [
        { to: 'idle', when: (c) => c.lostMs > 300 || !free(c) },
        { to: 'opening', when: (c) => c.present && !c.pose('fist') },
      ],
    },
    opening: {
      on: [
        { to: 'fired', when: (c) => handOpen(c) && !!c.features && c.features.depthRate > c.params.thrustRate },
        { to: 'idle', when: (c) => c.inStateMs > 120 || c.pose('fist') },
      ],
    },
    fired: { enter: 'motion.thrust', on: [{ to: 'idle', when: (c) => c.inStateMs > 400 }] },
  },
});

/**
 * Strappo: pugno chiuso tirato verso di sé (la mano si allontana dalla camera) per almeno 80 ms.
 * Resta "fired" finché il pugno non si riapre, così il grilletto non riparte da solo.
 */
export const pull = defineSequence({
  id: 'pull',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'pulling',
          when: (c) => engaged(c) && free(c) && c.heldMs('fist') >= 120 && !!c.features && c.features.depthRate < -c.params.pullRate,
        },
      ],
    },
    pulling: {
      on: [
        { to: 'idle', when: (c) => !c.pose('fist') || !c.features || c.features.depthRate > -c.params.pullRate * 0.6 },
        { to: 'fired', when: (c) => c.inStateMs >= 80 },
      ],
    },
    fired: { enter: 'motion.pull', on: [{ to: 'idle', when: (c) => (c.present && !c.pose('fist')) || c.lostMs > 400 }] },
  },
});

/** Alzata: palmo in su, la mano sale veloce per almeno 120 ms. */
export const rise = defineSequence({
  id: 'rise',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'rising',
          when: (c) =>
            engaged(c) && free(c) && c.stateOf('trigger') === 'idle' && handOpen(c) && !!c.features &&
            c.features.palmUp > 0.55 && c.features.vel.y > c.params.riseSpeed,
        },
      ],
    },
    rising: {
      on: [
        { to: 'idle', when: (c) => !c.features || c.features.palmUp < 0.35 || c.features.vel.y < c.params.riseSpeed * 0.6 },
        { to: 'fired', when: (c) => c.inStateMs >= 120 },
      ],
    },
    fired: { enter: 'motion.rise', on: [{ to: 'idle', when: (c) => c.inStateMs > 600 }] },
  },
});

/** Spazzata: mano di taglio (palmo di lato), passa veloce da un lato all'altro per almeno 100 ms. */
const knife = (c: SequenceContext) =>
  handOpen(c) && !!c.features && Math.abs(c.features.palmFacing) < 0.45 && Math.abs(c.features.palmUp) < 0.6;

export const sweep = defineSequence({
  id: 'sweep',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'sweeping',
          when: (c) => engaged(c) && free(c) && c.stateOf('trigger') === 'idle' && knife(c) && Math.abs(c.features!.vel.x) > c.params.sweepSpeed,
        },
      ],
    },
    sweeping: {
      on: [
        { to: 'idle', when: (c) => !knife(c) || Math.abs(c.features!.vel.x) < c.params.sweepSpeed * 0.6 },
        { to: 'fired', when: (c) => c.inStateMs >= 100 },
      ],
    },
    fired: { enter: 'motion.sweep', on: [{ to: 'idle', when: (c) => c.inStateMs > 600 }] },
  },
});

export default [thrust, pull, rise, sweep];
