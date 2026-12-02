// Sistema di input: a ogni frame raccoglie i dispositivi in un unico InputFrame (riusato, zero allocazioni).
import type { System } from '../../kernel/loop';
import { emptyFrame, resetFrame, type InputFrame } from './intents';
import type { KeyboardMouseDevice } from './keyboardMouse';

export interface InputDevice {
  id: string;
  poll(frame: InputFrame, realDt: number): void;
}

/** Un salto premuto resta valido per questo tempo anche se in quel frame non c'è un passo fisso. */
const JUMP_BUFFER_MS = 150;

export class InputSystem implements System {
  readonly id = 'input';
  readonly phase = 'input' as const;
  readonly frame: InputFrame = emptyFrame();
  private devices: InputDevice[] = [];
  private lastT = performance.now();
  private jumpAt = -Infinity;
  /** quando false il gameplay non riceve intenti (menu, conto alla rovescia) */
  gameplayEnabled = true;

  constructor(readonly kbm: KeyboardMouseDevice) {}

  addDevice(d: InputDevice): () => void {
    this.devices.push(d);
    return () => {
      this.devices = this.devices.filter((x) => x !== d);
    };
  }

  /** Il controller ha usato il salto: non va ripetuto nei passi successivi. */
  consumeJump(): void {
    this.jumpAt = -Infinity;
    this.frame.jump = false;
  }

  update(): void {
    const now = performance.now();
    const realDt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    const f = this.frame;
    resetFrame(f);
    this.kbm.poll(f);
    for (const d of this.devices) d.poll(f, realDt);
    const len = Math.hypot(f.move.x, f.move.z);
    if (len > 1) {
      f.move.x /= len;
      f.move.z /= len;
    }
    f.turn = Math.max(-1, Math.min(1, f.turn));
    // salto con buffer: la pressione non si perde nei frame senza passo fisso (schermi a 120/144 Hz)
    if (f.jump) this.jumpAt = now;
    f.jump = now - this.jumpAt < JUMP_BUFFER_MS;
  }
}
