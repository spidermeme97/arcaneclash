import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { coneBlocks, DEFAULT_SHIELD, ShieldSystem } from '../src/gameplay/shield';
import { gamePayload } from '../src/net/protocol';

const FWD = new THREE.Vector3(0, 0, -1);
const step = (s: ShieldSystem, seconds: number, want: boolean) => {
  for (let t = 0; t < seconds; t += 1 / 60) s.fixedUpdate(1 / 60, want, FWD);
};

describe('scudo', () => {
  it('si alza, fa il "colpo di scudo" una volta e consuma stamina', () => {
    const s = new ShieldSystem();
    let bash = 0;
    s.onBash = () => bash++;
    step(s, 1, true);
    expect(s.raised).toBe(true);
    expect(bash).toBe(1);
    expect(s.stamina).toBeCloseTo(1 - DEFAULT_SHIELD.drainPerS, 1);
  });

  it('blocca da davanti, non da dietro né di lato', () => {
    const s = new ShieldSystem();
    step(s, 0.1, true);
    // un colpo che arriva da davanti viaggia verso +z (verso il giocatore)
    expect(s.blocks(new THREE.Vector3(0, 0, 1))).toBe(true);
    expect(s.blocks(new THREE.Vector3(0, 0, -1))).toBe(false);
    expect(s.blocks(new THREE.Vector3(1, 0, 0))).toBe(false);
    expect(coneBlocks(FWD, new THREE.Vector3(0.3, 0, 1), DEFAULT_SHIELD.coneCos)).toBe(true);
  });

  it('abbassato non blocca nulla', () => {
    const s = new ShieldSystem();
    step(s, 0.1, false);
    expect(s.blocks(new THREE.Vector3(0, 0, 1))).toBe(false);
  });

  it('parata perfetta appena alzato: nessun costo; dopo, il colpo costa stamina', () => {
    const s = new ShieldSystem();
    step(s, 0.05, true);
    expect(s.absorb(30)).toEqual({ perfect: true, broke: false });
    const before = s.stamina;
    step(s, 0.4, true);
    const res = s.absorb(30);
    expect(res.perfect).toBe(false);
    expect(s.stamina).toBeLessThan(before - 0.2);
  });

  it('a stamina zero si rompe, non si rialza subito, poi torna', () => {
    const s = new ShieldSystem();
    let broke = 0;
    s.onBreak = () => broke++;
    step(s, 0.5, true);
    for (let i = 0; i < 10 && !s.broken; i++) s.absorb(40);
    expect(broke).toBe(1);
    expect(s.broken).toBe(true);
    step(s, 0.5, true);
    expect(s.raised).toBe(false);
    step(s, DEFAULT_SHIELD.breakS + 0.2, false);
    expect(s.broken).toBe(false);
    expect(s.stamina).toBeGreaterThan(0.2);
    step(s, 0.1, true);
    expect(s.raised).toBe(true);
  });

  it('da abbassato la stamina si ricarica fino a 1', () => {
    const s = new ShieldSystem();
    step(s, 3, true);
    step(s, 6, false);
    expect(s.stamina).toBe(1);
  });
});

describe('protocollo: direzione dello scudo', () => {
  it('"ps" accetta lo scudo facoltativo (compatibile con i client vecchi)', () => {
    const base = { k: 'ps', p: [0, 0, 0], yaw: 0, pitch: 0, ch: 0, w: false };
    expect(gamePayload.safeParse(base).success).toBe(true);
    expect(gamePayload.safeParse({ ...base, sd: [0, 0, -1] }).success).toBe(true);
    expect(gamePayload.safeParse({ ...base, sd: [0, 'x', -1] }).success).toBe(false);
  });
});
