// Combo tra elementi e riavvolgimento, con la fisica vera (Rapier WASM).
import { describe, expect, it } from 'vitest';
import { PhysicsAdapter } from '../src/adapters/physics/rapier';
import { MaterialLibrary } from '../src/adapters/render/materials';
import { PieceManager, type PieceDesc } from '../src/systems/destruction/pieces';
import { RewindSystem } from '../src/systems/rewind/rewind';

async function scene(descs: PieceDesc[]) {
  const physics = await PhysicsAdapter.create();
  // pavimento
  physics.createBody({ type: 'fixed', shape: { kind: 'box', half: [50, 0.5, 50] }, position: { x: 0, y: -0.5, z: 0 } });
  const pieces = new PieceManager(physics, new MaterialLibrary(), 64);
  pieces.add(descs);
  const rewind = new RewindSystem(pieces);
  const step = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) {
      pieces.fixedUpdate(1 / 60);
      if (!rewind.rewinding) physics.step(1 / 60);
      rewind.fixedUpdate(1 / 60);
    }
  };
  // un passo iniziale: le query spaziali di Rapier vedono i corpi solo dopo il primo passo
  step(1 / 60);
  return { pieces, rewind, step };
}

const box = (kind: PieceDesc['kind'], x: number, y: number, z = 0): PieceDesc => ({ kind, size: [1, 1, 1], pos: [x, y, z] });
const posOf = (pieces: PieceManager, i: number) => {
  const buf = pieces.snapshot();
  return { x: buf[i * 7]!, y: buf[i * 7 + 1]!, z: buf[i * 7 + 2]! };
};

describe('combo: fuoco/esplosione sul ghiaccio', () => {
  it('un pezzo congelato investito da un\'esplosione si frantuma e vola via', async () => {
    const { pieces, step } = await scene([box('stone', 0, 3)]);
    pieces.freeze({ x: 0, y: 3, z: 0 }, 1, 10);
    step(0.5);
    // congelato: resta sospeso
    expect(posOf(pieces, 0).y).toBeCloseTo(3, 1);
    pieces.explode({ x: -1, y: 3, z: 0 }, 3, 10);
    expect(pieces.lastShattered).toBe(1);
    step(0.4);
    expect(posOf(pieces, 0).x).toBeGreaterThan(0.5);
  });

  it('senza ghiaccio nessuna frantumazione', async () => {
    const { pieces } = await scene([box('stone', 0, 0.5)]);
    pieces.explode({ x: -1, y: 0.5, z: 0 }, 3, 10);
    expect(pieces.lastShattered).toBe(0);
  });
});

describe('combo: il legno brucia e il fuoco si propaga', () => {
  it('una trave abbastanza bruciata prende fuoco e incendia quella accanto', async () => {
    const { pieces, step } = await scene([box('wood', 0, 0.5), box('wood', 1.05, 0.5), box('stone', 2.1, 0.5)]);
    pieces.burnArea({ x: 0, y: 0.5, z: 0 }, 0.4, 0.6);
    expect(pieces.burningCount).toBe(1);
    step(3);
    expect(pieces.burningCount).toBeGreaterThanOrEqual(2);
  });

  it('la pietra non prende fuoco', async () => {
    const { pieces } = await scene([box('stone', 0, 0.5)]);
    pieces.burnArea({ x: 0, y: 0.5, z: 0 }, 0.4, 1);
    expect(pieces.burningCount).toBe(0);
  });
});

describe('riavvolgimento', () => {
  it('fino in fondo: la scena torna esattamente com\'era', async () => {
    const { pieces, rewind, step } = await scene([box('stone', 0, 0.5), box('stone', 0, 1.5)]);
    step(0.3); // a riposo: si salva l'istantanea di base
    pieces.explode({ x: -0.8, y: 1.5, z: 0 }, 2.5, 8);
    step(1.5);
    expect(Math.abs(posOf(pieces, 1).x)).toBeGreaterThan(0.3);
    rewind.start();
    step(3);
    expect(rewind.rewinding).toBe(false);
    const after = posOf(pieces, 1);
    // di nuovo nella posizione di partenza (la pila iniziale)
    expect(after.x).toBeCloseTo(0, 1);
    expect(after.y).toBeCloseTo(1.5, 1);
  });

  it('interrotto a metà: i pezzi a mezz\'aria ricadono (non restano sospesi)', async () => {
    const { pieces, rewind, step } = await scene([box('stone', 0, 0.5)]);
    step(0.3);
    pieces.explode({ x: 0, y: -0.3, z: 0 }, 2, 14, 1.2); // lo lancia in alto
    step(1.2);
    rewind.start();
    step(0.25); // torna indietro di poco: il pezzo è in aria
    const mid = posOf(pieces, 0).y;
    rewind.stop();
    step(4); // da ~15 m servono quasi 2 s di caduta, più l'assestamento
    const end = posOf(pieces, 0).y;
    expect(mid).toBeGreaterThan(2);
    // a terra (un cubo di 1 m appoggiato di spigolo arriva a ~0,87)
    expect(end).toBeLessThan(0.9);
  });
});
