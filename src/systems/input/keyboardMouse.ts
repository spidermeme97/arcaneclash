// Dispositivo tastiera + mouse → intenti, secondo le associazioni in content/bindings.
import type { KbmBindings } from '../../sdk';
import type { InputFrame } from './intents';

export class KeyboardMouseDevice {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private released = new Set<string>();
  private mouseDx = 0;
  private mouseDy = 0;
  private wheelDelta = 0;
  private wheelOpen = false;
  private wheelVec = { x: 0, y: 0 };
  /** true quando il gioco è attivo (non nei menu) */
  active = false;
  /** in modalità mani il mouse non serve per guardare */
  pointerLockWanted = true;
  sensitivity = 1;

  constructor(private canvas: HTMLElement, public bindings: KbmBindings, private onPointerLockLost: () => void) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    canvas.addEventListener('wheel', this.onWheel, { passive: true });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', this.onLockChange);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  requestLock(): void {
    if (!this.pointerLockWanted || this.locked) return;
    const req = this.canvas.requestPointerLock?.();
    if (req && typeof (req as Promise<void>).catch === 'function') (req as Promise<void>).catch(() => {});
  }

  releaseLock(): void {
    if (this.locked) document.exitPointerLock();
  }

  private isTyping(e: Event): boolean {
    const t = e.target as HTMLElement | null;
    return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (this.isTyping(e)) return;
    if (this.active && (e.code === 'Tab' || e.code === 'Space')) e.preventDefault();
    if (!this.down.has(e.code)) this.pressed.add(e.code);
    this.down.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.down.delete(e.code);
    this.released.add(e.code);
  };

  private readonly onBlur = () => {
    for (const c of this.down) this.released.add(c);
    this.down.clear();
  };

  private readonly onMouseDown = (e: MouseEvent) => {
    if (!this.active) return;
    if (this.pointerLockWanted && !this.locked) {
      this.requestLock();
      return; // il primo click serve solo a catturare il mouse
    }
    const code = `Mouse${e.button}`;
    this.down.add(code);
    this.pressed.add(code);
  };

  private readonly onMouseUp = (e: MouseEvent) => {
    const code = `Mouse${e.button}`;
    if (this.down.delete(code)) this.released.add(code);
  };

  private readonly onMouseMove = (e: MouseEvent) => {
    if (!this.locked) return;
    this.mouseDx += e.movementX;
    this.mouseDy += e.movementY;
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (this.active) this.wheelDelta += Math.sign(e.deltaY);
  };

  private readonly onLockChange = () => {
    if (!this.locked && this.active && this.pointerLockWanted) this.onPointerLockLost();
  };

  private any(codes: string[], set: Set<string>): boolean {
    for (const c of codes) if (set.has(c)) return true;
    return false;
  }

  /** Scrive lo stato di questo frame nell'InputFrame condiviso. */
  poll(frame: InputFrame): void {
    const b = this.bindings;
    const d = this.down;
    const p = this.pressed;

    if (this.active) {
      // eventi globali (anche in pausa servono pausa/debug)
      if (this.any(b.pause, p)) frame.events.push({ type: 'pause' });
      if (this.any(b.debug, p)) frame.events.push({ type: 'debug' });
      if (this.any(b.mute, p)) frame.events.push({ type: 'mute' });
      if (this.any(b.record, p)) frame.events.push({ type: 'record' });
      for (const id in b.actions) {
        const keys = b.actions[id]!;
        if (this.any(keys, p)) frame.events.push({ type: 'action', id, phase: 'begin' });
        if (this.any(keys, this.released)) frame.events.push({ type: 'action', id, phase: 'end' });
      }
      if (this.any(b.reset, p)) frame.events.push({ type: 'reset' });
      if (this.any(b.teleport, p)) frame.events.push({ type: 'teleport' });
      if (this.any(b.view, p)) frame.events.push({ type: 'view' });
      for (let i = 0; i < b.slots.length; i++) {
        if (p.has(b.slots[i]!)) frame.events.push({ type: 'select', index: i });
      }
      if (this.wheelDelta !== 0) frame.events.push({ type: 'select-delta', delta: this.wheelDelta });

      const mx = (this.any(b.right, d) ? 1 : 0) - (this.any(b.left, d) ? 1 : 0);
      const mz = (this.any(b.forward, d) ? 1 : 0) - (this.any(b.back, d) ? 1 : 0);
      const len = Math.hypot(mx, mz) || 1;
      frame.move.x += mx / len;
      frame.move.z += mz / len;
      frame.sprint ||= this.any(b.sprint, d);
      frame.jump ||= this.any(b.jump, p);
      if (this.any(b.dash, p)) {
        // direzione: quella in cui ti stai muovendo, in avanti se sei fermo
        const l = Math.hypot(frame.move.x, frame.move.z);
        frame.events.push({ type: 'dash', dir: l > 0.1 ? { x: frame.move.x / l, z: frame.move.z / l } : { x: 0, z: 1 } });
      }
      frame.turn += (this.any(b.turnRight, d) ? 1 : 0) - (this.any(b.turnLeft, d) ? 1 : 0);

      // ruota radiale: tieni premuto, muovi il mouse, rilascia
      const k = 0.0022 * this.sensitivity;
      if (this.any(b.wheel, p) && !this.wheelOpen) {
        this.wheelOpen = true;
        this.wheelVec = { x: 0, y: 0 };
        frame.events.push({ type: 'wheel', phase: 'open', dir: { x: 0, y: 0 } });
      }
      if (this.wheelOpen) {
        this.wheelVec.x += this.mouseDx;
        this.wheelVec.y -= this.mouseDy;
        const l = Math.hypot(this.wheelVec.x, this.wheelVec.y);
        if (l > 120) {
          this.wheelVec.x *= 120 / l;
          this.wheelVec.y *= 120 / l;
        }
        const dir = { x: this.wheelVec.x / 120, y: this.wheelVec.y / 120 };
        if (this.any(b.wheel, this.released) || this.any(b.cast, p)) {
          this.wheelOpen = false;
          frame.events.push({ type: 'wheel', phase: 'confirm', dir });
        } else if (this.any(b.cancel, p)) {
          this.wheelOpen = false;
          frame.events.push({ type: 'wheel', phase: 'cancel', dir });
        } else {
          frame.events.push({ type: 'wheel', phase: 'update', dir });
        }
      } else {
        frame.look.yaw -= this.mouseDx * k;
        frame.look.pitch -= this.mouseDy * k;
        if (this.any(b.cast, p)) frame.events.push({ type: 'cast', phase: 'begin', source: 'kbm', hand: 'main' });
        if (this.any(b.cast, this.released)) frame.events.push({ type: 'cast', phase: 'release', source: 'kbm', hand: 'main' });
        if (this.any(b.cancel, p)) frame.events.push({ type: 'cast', phase: 'cancel', source: 'kbm', hand: 'main' });
        frame.castHeld ||= this.any(b.cast, d);
        // scudo: tieni premuto (di default il tasto destro, che annulla anche una carica in corso)
        if (this.any(b.shield, d)) frame.shield = true;
      }
    } else if (this.any(b.pause, p)) {
      frame.events.push({ type: 'pause' });
    }

    this.pressed.clear();
    this.released.clear();
    this.mouseDx = 0;
    this.mouseDy = 0;
    this.wheelDelta = 0;
  }
}
