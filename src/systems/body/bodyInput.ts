// Dispositivo "corpo": trasforma testa e braccia in intenti (visuale e corsa). Opzionale e separato dalle
// mani: legge la stessa webcam ma il gioco vede solo `look` e `move`/`sprint` nell'InputFrame.
import type { InputDevice } from '../input/input';
import type { InputFrame } from '../input/intents';
import type { BodyFrame, BodySource } from '../../adapters/bodytracking/source';
import { HeadLook } from './headLook';
import { ArmSwing } from './armSwing';

export type BodyRawListener = (f: BodyFrame) => void;

export class BodyInput implements InputDevice {
  readonly id = 'body';
  readonly head = new HeadLook();
  readonly arms = new ArmSwing();
  source: BodySource | null = null;
  /** la testa muove la visuale */
  headLook = false;
  /** muovere le braccia fa correre */
  armRun = false;
  private rawListeners = new Set<BodyRawListener>();
  private wasRunning = false;

  async start(source: BodySource): Promise<void> {
    this.stop();
    await source.start();
    this.source = source;
    this.head.reset();
    this.arms.reset();
  }

  stop(): void {
    this.source?.stop();
    this.source = null;
    this.head.reset();
    this.arms.reset();
  }

  /** frame grezzi (per il registratore delle sessioni) */
  onRawFrame(fn: BodyRawListener): () => void {
    this.rawListeners.add(fn);
    return () => this.rawListeners.delete(fn);
  }

  /** Il giocatore guarda dritto lo schermo: rimisura la posizione neutra della testa. */
  recenter(): void {
    this.head.recenter();
  }

  /** Corsa con le braccia in corso: i gesti delle mani in questo momento sono il movimento delle braccia, non magie. */
  get running(): boolean {
    return this.armRun && this.arms.running;
  }

  poll(frame: InputFrame, realDt: number, now = performance.now()): void {
    const src = this.source;
    if (!src) return;
    for (let f = src.poll(); f; f = src.poll()) {
      for (const l of this.rawListeners) l(f);
      if (f.kind === 'face') this.head.ingest(f.head, f.t);
      else this.arms.ingest(f);
    }
    if (this.headLook) {
      const r = this.head.update(now);
      frame.look.yaw += r.yaw * realDt;
      frame.look.pitch += r.pitch * realDt;
    }
    const running = this.armRun && this.arms.update(now);
    if (running) {
      frame.move.z = Math.max(frame.move.z, 1);
      frame.sprint = true;
      if (frame.aimSource === 'hands') {
        frame.castHeld = false;
        frame.offCastHeld = false;
      }
      // le mani che oscillano non devono lanciare magie: via gesti e inizi di lancio delle mani
      // (rilasci e annullamenti restano, così un lancio già iniziato si chiude bene)
      const ev = frame.events;
      let w = 0;
      for (let i = 0; i < ev.length; i++) {
        const e = ev[i]!;
        const drop = e.type === 'gesture' || (e.type === 'cast' && e.phase === 'begin' && e.source === 'hands');
        if (!drop) ev[w++] = e;
      }
      ev.length = w;
      // appena si parte: un lancio delle mani già in carica si annulla
      if (!this.wasRunning) {
        ev.push({ type: 'cast', phase: 'cancel', source: 'hands', hand: 'main' }, { type: 'cast', phase: 'cancel', source: 'hands', hand: 'off' });
      }
    }
    this.wasRunning = running;
  }
}
