// "Erba che si tocca": un piccolo insieme di spinte (x, z, raggio, forza) che lo shader dell'erba legge
// per piegare i fili lontano dal giocatore, dalle esplosioni, dal vento e dai vortici.
// Slot 0 = giocatore (persistente); gli altri sono impulsi che si esauriscono da soli.
import * as THREE from 'three';

export const MAX_PUSHERS = 8;

interface Impulse {
  x: number;
  z: number;
  radius: number;
  strength: number;
  t: number;
  dur: number;
}

export class GrassForces {
  /** uniform condiviso: vec4(x, z, raggio, forza) */
  readonly uniform = { value: Array.from({ length: MAX_PUSHERS }, () => new THREE.Vector4(0, 0, 0, 0)) };
  private impulses: Impulse[] = Array.from({ length: MAX_PUSHERS - 1 }, () => ({ x: 0, z: 0, radius: 0, strength: 0, t: 0, dur: 0 }));
  private player = { x: 0, z: 0, radius: 0.75, strength: 0 };

  setPlayer(x: number, z: number, strength = 1): void {
    this.player.x = x;
    this.player.z = z;
    this.player.strength = strength;
  }

  /** Spinta radiale temporanea (onda d'urto, raffica, vortice). */
  impulse(x: number, z: number, radius: number, strength: number, dur: number): void {
    // riusa lo slot vicino (es. vortice che si muove) oppure il più esaurito
    let slot = this.impulses[0]!;
    let best = -Infinity;
    for (const s of this.impulses) {
      const near = s.dur > 0 && Math.abs(s.x - x) + Math.abs(s.z - z) < radius * 0.5;
      const score = near ? 10 : s.dur <= 0 ? 5 : s.t / s.dur;
      if (score > best) {
        best = score;
        slot = s;
      }
    }
    const keep = slot.dur > 0 && best >= 10 ? Math.min(slot.t, 0.08) : 0;
    slot.x = x;
    slot.z = z;
    slot.radius = radius;
    slot.strength = strength;
    slot.t = keep;
    slot.dur = Math.max(0.1, dur);
  }

  /** Forza corrente di un impulso (salita rapida, discesa morbida). */
  static envelope(t: number, dur: number): number {
    if (dur <= 0 || t >= dur) return 0;
    const rise = Math.min(0.08, dur * 0.2);
    if (t < rise) return t / rise;
    const k = (t - rise) / (dur - rise);
    return (1 - k) * (1 - k);
  }

  update(dt: number): void {
    const u = this.uniform.value;
    u[0]!.set(this.player.x, this.player.z, this.player.radius, this.player.strength);
    for (let i = 0; i < this.impulses.length; i++) {
      const s = this.impulses[i]!;
      const v = u[i + 1]!;
      if (s.dur <= 0) {
        v.set(0, 0, 0, 0);
        continue;
      }
      s.t += dt;
      const e = GrassForces.envelope(s.t, s.dur);
      if (e <= 0) {
        s.dur = 0;
        v.set(0, 0, 0, 0);
        continue;
      }
      v.set(s.x, s.z, s.radius, s.strength * e);
    }
  }

  /** Numero di spinte attive (giocatore incluso se ha forza). */
  get active(): number {
    let n = this.player.strength > 0 ? 1 : 0;
    for (const s of this.impulses) if (s.dur > 0) n++;
    return n;
  }

  clear(): void {
    for (const s of this.impulses) s.dur = 0;
    for (const v of this.uniform.value) v.set(0, 0, 0, 0);
  }
}

/** Istanza condivisa: la scrivono VFX e mondo, la legge lo shader dell'erba. */
export const grassForces = new GrassForces();
