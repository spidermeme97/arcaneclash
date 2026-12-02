import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BotLink } from '../src/gameplay/modes/duel/bot';
import type { GamePayload } from '../src/net/protocol';

function makeBot() {
  const out: GamePayload[] = [];
  const bot = new BotLink(
    { heightAt: () => 0, playerCenter: (o) => o.set(0, 0.9, 0), playerCharging: () => 0 },
    [0, 20],
    0.6,
  );
  bot.events = { onPayload: (p) => out.push(p) };
  bot.update(0.016);
  bot.send({ k: 'match', phase: 'fight', round: 1, hp: [100, 100], score: [0, 0], t: 0, winner: -1 });
  return { bot, out };
}

describe('rivale (bot)', () => {
  it('prima di lanciare carica in modo visibile (ch > 0 nello stato)', () => {
    const { bot, out } = makeBot();
    for (let i = 0; i < 60 * 6; i++) bot.update(1 / 60);
    const firstCast = out.findIndex((p) => p.k === 'cast');
    expect(firstCast).toBeGreaterThan(0);
    const before = out.slice(0, firstCast).filter((p): p is Extract<GamePayload, { k: 'ps' }> => p.k === 'ps');
    expect(before.some((p) => p.ch > 0.2)).toBe(true);
  });

  it('subisce il rinculo', () => {
    const { bot, out } = makeBot();
    for (let i = 0; i < 10; i++) bot.update(1 / 60);
    const ps = () => out.filter((p): p is Extract<GamePayload, { k: 'ps' }> => p.k === 'ps').at(-1)!;
    const z0 = ps().p[2];
    bot.knock(new THREE.Vector3(0, 0, 12), 0);
    for (let i = 0; i < 30; i++) bot.update(1 / 60);
    expect(ps().p[2] - z0).toBeGreaterThan(1);
  });
});
