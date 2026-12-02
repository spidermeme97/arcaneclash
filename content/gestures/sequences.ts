// Sequenze temporali: combinano pose e tempo ed emettono eventi con nome.
// Ogni mano ha le sue copie di queste sequenze; HandInput decide quali eventi contano
// secondo la modalità scelta (mani libere: ogni mano lancia o para; classica: mano libera a pugno = scudo)
// e le associazioni in content/bindings/hands.default.ts.
import { defineSequence, type SequenceContext } from '../../src/sdk';

/** La mano è scesa sotto la scatola di interazione (braccio a riposo). */
const lowered = (c: SequenceContext) => !!c.features && c.features.cursor.y > 1.22;

/**
 * Alza la mano aperta (almeno 3 dita distese) per 300 ms per agganciare il controllo.
 * Dopo una perdita, per 4 s basta rialzarla per 60 ms (riaggancio rapido).
 * Si sgancia perdendo la mano per ~1,5 s oppure abbassandola sotto la scatola per 0,7 s
 * (così il braccio a riposo, con le dita piegate, non viene scambiato per un pugno).
 */
export const engage = defineSequence({
  id: 'engage',
  initial: 'idle',
  states: {
    // la mano dev'essere vista ORA: la tolleranza della posa copre i fotogrammi storti, non quelli mancanti
    idle: { on: [{ to: 'engaged', when: (c) => c.present && c.heldMs('hand-up') >= 300 && !lowered(c) }] },
    engaged: {
      enter: 'engaged',
      on: [
        { to: 'lost', when: (c) => c.lostMs > 1500 },
        {
          to: 'resting',
          when: (c) => lowered(c) && c.stateOf('trigger') === 'idle' && c.stateOf('shield') === 'idle' && c.stateOf('guard') === 'idle',
        },
      ],
    },
    resting: {
      on: [
        { to: 'engaged', when: (c) => !lowered(c) },
        { to: 'lost', when: (c) => c.inStateMs > 700 || c.lostMs > 1500 },
      ],
    },
    lost: { enter: 'disengaged', on: [{ to: 'recent', when: () => true }] },
    // appena persa: per qualche secondo basta rialzare la mano (anche solo un attimo) per riagganciare
    recent: {
      on: [
        { to: 'engaged', when: (c) => c.present && c.heldMs('hand-up') >= 60 && !lowered(c) },
        { to: 'idle', when: (c) => c.inStateMs > 4000 },
      ],
    },
  },
});

/** "Grilletto": pizzico o pugno = premi; riapri la mano = rilascia. */
export const trigger = defineSequence({
  id: 'trigger',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'held',
          when: (c) =>
            c.stateOf('engage') === 'engaged' &&
            c.stateOf('radial') === 'idle' &&
            // dopo uno Strappo il pugno è ancora chiuso: non deve ripartire una carica
            c.stateOf('pull') !== 'fired' &&
            (c.pose('pinch') || c.pose('fist')),
        },
      ],
    },
    held: {
      enter: 'trigger.begin',
      frame: 'trigger.hold',
      on: [
        // un gesto di movimento ha preso il posto del lancio: la carica si annulla
        { to: 'cancelled', when: (c) => c.stateOf('thrust') === 'fired' || c.stateOf('pull') === 'fired' },
        // all'apertura si aspetta un attimo (max 120 ms) per capire se è una Spinta
        { to: 'released', when: (c) => c.present && !c.pose('pinch') && !c.pose('fist') && c.stateOf('thrust') !== 'opening' },
        // mano persa: si aspetta che ricompaia (le pose restano congelate ~0,9 s). Se ricompare aperta è un
        // rilascio (aprire di scatto la mano spesso la "sfoca" e il tracker la perde per qualche frame);
        // se ricompare chiusa la carica continua. Solo se resta persa a lungo la carica si annulla.
        { to: 'cancelled', when: (c) => c.lostMs > 850 },
      ],
    },
    released: { enter: 'trigger.release', on: [{ to: 'idle', when: () => true }] },
    cancelled: { enter: 'trigger.cancel', on: [{ to: 'idle', when: () => true }] },
  },
});

/**
 * Subito dopo un rilascio: per 500 ms la mano che ha appena lanciato non alza lo scudo a palmo.
 * Chi lancia apre la mano spingendola in avanti (gesto naturale di "tiro"): senza questa pausa ogni lancio
 * era seguito da uno scudo alzato per secondi. Deve stare dopo `trigger` (vede lo stato "released").
 */
export const castRecovery = defineSequence({
  id: 'cast-recovery',
  initial: 'idle',
  states: {
    idle: { on: [{ to: 'recovering', when: (c) => c.stateOf('trigger') === 'released' }] },
    recovering: { on: [{ to: 'idle', when: (c) => c.inStateMs > 500 }] },
  },
});

/** Scudo della mano libera: pugno chiuso = scudo alzato, riapri la mano = abbassato. */
export const shield = defineSequence({
  id: 'shield',
  initial: 'idle',
  states: {
    idle: {
      on: [{ to: 'up', when: (c) => c.stateOf('engage') === 'engaged' && c.pose('fist') }],
    },
    up: {
      enter: 'shield.begin',
      frame: 'shield.hold',
      on: [
        { to: 'down', when: (c) => c.present && !c.pose('fist') },
        // tolleranza breve: un frame perso dal tracking non deve far cadere lo scudo
        { to: 'down', when: (c) => c.lostMs > 250 },
      ],
    },
    down: { enter: 'shield.end', on: [{ to: 'idle', when: () => true }] },
  },
});

/**
 * Scudo "a palmo", per qualsiasi mano: spingi il palmo aperto verso lo schermo e tienilo lì.
 * Chiudere il pugno o pizzicare lo abbassa subito, così dalla parata si passa al contrattacco.
 */
export const guard = defineSequence({
  id: 'guard',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'up',
          when: (c) =>
            c.stateOf('engage') === 'engaged' &&
            c.stateOf('radial') === 'idle' &&
            // appena lanciato: la mano che si apre in avanti non è una parata
            c.stateOf('cast-recovery') === 'idle' &&
            // la Spinta apre la mano andando avanti: non è uno scudo
            c.stateOf('thrust') !== 'opening' &&
            c.stateOf('thrust') !== 'fired' &&
            // solo una spinta appena fatta: una mano rimasta avanti dopo un gesto non alza lo scudo
            c.pose('palm-push') &&
            c.heldMs('palm-push') < 250,
        },
      ],
    },
    up: {
      enter: 'guard.begin',
      frame: 'guard.hold',
      on: [
        { to: 'down', when: (c) => c.present && (!c.pose('palm-push') || c.pose('fist') || c.pose('pinch')) },
        // tolleranza breve: un frame perso dal tracking non deve far cadere lo scudo
        { to: 'down', when: (c) => c.lostMs > 250 },
      ],
    },
    down: { enter: 'guard.end', on: [{ to: 'idle', when: () => true }] },
  },
});

/**
 * Ruota radiale: tieni il segno "V" per aprirla, muovi la mano per scegliere, cambia posa per confermare.
 * Dopo la conferma c'è una pausa di 300 ms: chi conferma chiudendo il pugno non lancia per sbaglio.
 */
export const radial = defineSequence({
  id: 'radial',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'open',
          when: (c) => c.stateOf('engage') === 'engaged' && c.stateOf('trigger') === 'idle' && c.heldMs('victory') >= 250,
        },
      ],
    },
    open: {
      enter: 'radial.open',
      frame: 'radial.update',
      on: [
        { to: 'confirm', when: (c) => c.present && !c.pose('victory') && c.inStateMs > 150 },
        { to: 'cancel', when: (c) => c.lostMs > 400 },
      ],
    },
    confirm: { enter: 'radial.confirm', on: [{ to: 'settle', when: () => true }] },
    cancel: { enter: 'radial.cancel', on: [{ to: 'settle', when: () => true }] },
    settle: {
      on: [{ to: 'idle', when: (c) => c.inStateMs > 300 && !c.pose('fist') && !c.pose('pinch') }],
    },
  },
});

export default [engage, trigger, castRecovery, shield, guard, radial];
