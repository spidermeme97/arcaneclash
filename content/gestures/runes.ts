// Rune: tieni l'indice puntato (gli altri diti chiusi) e disegna una forma nell'aria, poi apri la mano.
// Cerchio, triangolo (punta in alto), zigzag a fulmine, spirale. Il riconoscimento delle forme è in
// src/systems/gestures/strokes.ts; qui c'è solo quando si inizia e quando si finisce di disegnare.
// Emette "rune.begin", "rune.point" (ogni frame mentre disegni), "rune.end" e "rune.cancel".
import { defineSequence } from '../../src/sdk';

export const rune = defineSequence({
  id: 'rune',
  initial: 'idle',
  states: {
    idle: {
      on: [
        {
          to: 'drawing',
          when: (c) =>
            c.stateOf('engage') === 'engaged' &&
            c.stateOf('radial') === 'idle' &&
            c.stateOf('guard') !== 'up' &&
            c.stateOf('run') !== 'running' &&
            c.heldMs('point') >= 200,
        },
      ],
    },
    drawing: {
      enter: 'rune.begin',
      frame: 'rune.point',
      on: [
        // fine: la mano si apre (o pizzica) → si riconosce la forma
        { to: 'done', when: (c) => c.present && !c.pose('point') && c.inStateMs > 250 },
        { to: 'cancelled', when: (c) => c.lostMs > 300 || c.inStateMs > 5000 },
      ],
    },
    done: { enter: 'rune.end', on: [{ to: 'idle', when: (c) => !c.pose('point') }] },
    cancelled: { enter: 'rune.cancel', on: [{ to: 'idle', when: (c) => !c.pose('point') }] },
  },
});

export default [rune];
