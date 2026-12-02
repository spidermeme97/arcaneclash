import { describe, expect, it } from 'vitest';
import { FfaMatch } from '../src/combat/ffa';
import { FFA_RULES, type FfaRules } from '../src/combat/rules';
import { ffaSpawn } from '../src/gameplay/modes/ffa/ffa';

const R: FfaRules = { ...FFA_RULES, roundsToWin: 2, lobbyS: 5, countdownS: 3, roundS: 60, roundEndS: 2 };

function inFight(seats = 4, players = 4): FfaMatch {
  const m = new FfaMatch(seats, R);
  for (let i = 0; i < players; i++) m.join(i);
  m.startNow();
  m.tick(R.countdownS);
  expect(m.phase).toBe('fight');
  return m;
}

describe('tutti contro tutti: regole della partita', () => {
  it('in sala aspetta almeno due maghi, poi parte da sola; a stanza piena subito', () => {
    const m = new FfaMatch(4, R);
    m.join(0);
    expect(m.lobbyT).toBe(-1);
    m.tick(100);
    expect(m.phase).toBe('waiting');
    m.join(1);
    expect(m.lobbyT).toBe(R.lobbyS);
    m.tick(3);
    m.join(2); // ogni arrivo fa ripartire l'attesa
    expect(m.lobbyT).toBe(R.lobbyS);
    expect(m.tick(R.lobbyS)).toBe(true);
    expect(m.phase).toBe('countdown');
    expect(m.inRound).toEqual([true, true, true, false]);

    const full = new FfaMatch(3, R);
    full.join(0);
    full.join(1);
    full.join(2);
    full.tick(0.01);
    expect(full.phase).toBe('countdown');
  });

  it("l'ultimo in piedi vince il round; chi arriva tardi guarda", () => {
    const m = inFight(5, 3);
    m.join(3);
    expect(m.inRound[3]).toBe(false);
    expect(m.snapshot().hp[3]).toBeNull();
    m.setHp(3, 0); // non è in gioco: non conta
    m.setHp(1, 0);
    m.tick(0.1);
    expect(m.phase).toBe('fight');
    expect(m.alive).toEqual([true, false, true, false, false]);
    m.setHp(0, -5);
    m.tick(0.1);
    expect(m.phase).toBe('roundEnd');
    expect(m.winner).toBe(2);
    expect(m.score[2]).toBe(1);
    // round dopo: entra anche il ritardatario
    m.tick(R.roundEndS);
    expect(m.phase).toBe('countdown');
    expect(m.round).toBe(2);
    expect(m.inRound[3]).toBe(true);
    expect(m.hp.slice(0, 4)).toEqual([100, 100, 100, 100]);
  });

  it('chi arriva a roundsToWin vince la partita; la rivincita azzera i punti', () => {
    const m = inFight(3, 3);
    for (let r = 0; r < 2; r++) {
      m.setHp(1, 0);
      m.setHp(2, 0);
      m.tick(0.1);
      if (r === 0) {
        m.tick(R.roundEndS);
        m.tick(R.countdownS);
      }
    }
    expect(m.phase).toBe('matchEnd');
    expect(m.winner).toBe(0);
    expect(m.tick(100)).toBe(false);
    expect(m.rematch()).toBe(true);
    expect(m.score).toEqual([0, 0, 0]);
    expect(m.phase).toBe('countdown');
    expect(m.round).toBe(1);
  });

  it('allo scadere del tempo vince chi ha più vita; pari = nessuno', () => {
    const m = inFight(3, 3);
    m.setHp(0, 50);
    m.setHp(1, 70);
    m.setHp(2, 30);
    m.tick(R.roundS);
    expect(m.phase).toBe('roundEnd');
    expect(m.winner).toBe(1);

    const tie = inFight(2, 2);
    tie.tick(R.roundS);
    expect(tie.winner).toBe(-1);
    expect(tie.score).toEqual([0, 0]);
  });

  it('chi esce lascia il round; se resta uno solo vince lui, se restano in pochi si torna in sala', () => {
    const m = inFight(4, 3);
    m.leave(1);
    m.leave(2);
    m.tick(0.1);
    expect(m.winner).toBe(0);
    m.tick(R.roundEndS);
    expect(m.phase).toBe('waiting');

    const c = new FfaMatch(4, R);
    c.join(0);
    c.join(1);
    c.startNow();
    c.leave(1);
    c.tick(0.1);
    expect(c.phase).toBe('waiting');
    expect(c.startNow()).toBe(false);
  });

  it('i punti di partenza stanno in cerchio, lontani tra loro e rivolti al centro', () => {
    const seats = 6;
    const pts = Array.from({ length: seats }, (_, i) => ffaSpawn(i, seats));
    expect(pts[0]!.x).toBeCloseTo(0);
    expect(pts[0]!.z).toBeCloseTo(14);
    for (let i = 0; i < seats; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % seats]!;
      expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(10);
      // avanti = (-sin yaw, -cos yaw) deve puntare al centro
      const fx = -Math.sin(p.yaw);
      const fz = -Math.cos(p.yaw);
      expect(fx * -p.x + fz * -p.z).toBeGreaterThan(13.9);
    }
  });
});
