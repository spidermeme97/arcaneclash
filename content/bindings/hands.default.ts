// Associazioni gesti → intenti. Per cambiare il selettore incantesimi usa:
//   selector: { type: 'finger-count', holdMs: 400 }   // mostra N dita per scegliere l'incantesimo N
// Cosa fa la mano libera (mani libere o classica con scudo a pugno) è un'impostazione del giocatore, non un'associazione.
import { defineHandBindings } from '../../src/sdk';

export default defineHandBindings({
  id: 'default',
  engage: 'engage',
  trigger: 'trigger',
  shield: 'shield',
  guard: 'guard',
  selector: { type: 'radial', sequence: 'radial' },
  cursor: 'palm',
  // visuale che ruota ai bordi: parte piano (mira fine) e accelera se resti nella zona
  edgePan: { enabled: true, zone: 0.12, speed: 1.4, maxSpeed: 3.4, rampS: 0.7 },
  releaseAimLagMs: 110,
  // mira più ferma mentre lanci: torna a dove puntavi prima di chiudere la mano e, durante la carica,
  // la mano sposta la mira solo a metà. Non è mira assistita (nessun aiuto sui bersagli): nel duello resta equo.
  castAim: { anchorLagMs: 150, sensitivity: 0.5, smoothMs: 60 },
});
