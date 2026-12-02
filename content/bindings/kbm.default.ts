// Tastiera e mouse. Codici tasto = KeyboardEvent.code. Mouse0 = sinistro, Mouse2 = destro.
import { defineKbmBindings } from '../../src/sdk';

export default defineKbmBindings({
  id: 'default',
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  turnLeft: ['KeyQ'],
  turnRight: ['KeyE'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  /** scatto/scivolata: di lato con A/D, in avanti (scivolata) con W o da fermo. Non Ctrl: Ctrl+W chiude la scheda */
  dash: ['KeyC'],
  cast: ['Mouse0'],
  cancel: ['Mouse2'],
  /** tieni premuto per alzare lo scudo */
  shield: ['Mouse2'],
  wheel: ['Tab', 'KeyF'],
  slots: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'],
  reset: ['KeyR'],
  teleport: ['KeyG'],
  view: ['KeyV'],
  pause: ['Escape', 'KeyP'],
  mute: ['KeyM'],
  debug: ['Backslash', 'Backquote'],
  record: ['KeyK'],
  // azioni dei moduli (Mouse1 = tasto centrale)
  actions: {
    domain: ['KeyX'],
    'minimal-circle': ['KeyZ'],
    melee: ['KeyT', 'Mouse1'],
    'weapon-next': ['KeyB'],
    chant: ['KeyH'],
    breath: ['KeyN'],
  },
});
