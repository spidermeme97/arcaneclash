// Maghi nemici della sandbox (modulo A): cervello puro e deterministico, profili di difficoltà,
// punti di nascita, vita e rinascita del giocatore.
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/kernel/rng';
import {
  ENEMY_CAST_RANGE,
  ENEMY_PARRY_LEAD_S,
  PLAYER_RESPAWN_S,
  PLAYER_SPAWN_GRACE_S,
  aimError,
  createEnemyMind,
  createEnemyOutput,
  createPlayerLife,
  farthestPoint,
  pickSpawn,
  playerFell,
  playerHittable,
  reviveEnemy,
  thinkEnemy,
  tickPlayerLife,
  type EnemyBrainParams,
  type EnemyInput,
  type EnemyMind,
  type EnemyOutput,
} from '../src/combat';
import { enemyProfileSchema, type EnemyProfile } from '../src/sdk';
import easyRaw from '../content/enemies/easy';
import mediumRaw from '../content/enemies/medium';
import hardRaw from '../content/enemies/hard';

const DT = 1 / 60;
const EASY: EnemyProfile = enemyProfileSchema.parse(easyRaw);
const MEDIUM: EnemyProfile = enemyProfileSchema.parse(mediumRaw);
const HARD: EnemyProfile = enemyProfileSchema.parse(hardRaw);
const LEVELS = [EASY, MEDIUM, HARD] as const;

function input(o: Partial<EnemyInput> = {}): EnemyInput {
  return {
    x: 0, z: 0, homeX: 0, homeZ: 0, player: true, playerX: 0, playerZ: 20, hpFrac: 1,
    threat: false, threatEta: 0.6, canCast: true, canMove: true, los: true, mayAttack: true, dt: DT, ...o,
  };
}

/** Mente pronta a combattere: niente lanci per un po' (per isolare le reazioni). */
function calmMind(nextCast = 99): EnemyMind {
  const m = createEnemyMind();
  reviveEnemy(m, nextCast);
  return m;
}

interface ReactionTrace {
  /** primo istante con lo scudo alzato o in schivata (s dal lancio visto), null = nessuna reazione */
  first: number | null;
  shieldAt: number | null;
  dodged: boolean;
  shielded: boolean;
}

/** Il giocatore lancia verso il nemico al tempo 0: cosa fa il nemico nei 2 s successivi. */
function reactTo(p: EnemyBrainParams, seed: number, eta: number): ReactionTrace {
  const m = calmMind();
  const rng = new Rng(seed);
  const out = createEnemyOutput();
  const tr: ReactionTrace = { first: null, shieldAt: null, dodged: false, shielded: false };
  for (let k = 0; k * DT < 2; k++) {
    const t = k * DT;
    thinkEnemy(m, p, input({ threat: k === 0, threatEta: eta }), rng, out);
    const dodging = m.state === 'dodge';
    const shieldStarted = m.shieldT > 0;
    if ((dodging || shieldStarted) && tr.first === null) tr.first = t;
    if (out.shield && tr.shieldAt === null) tr.shieldAt = t;
    if (dodging) tr.dodged = true;
    if (shieldStarted) tr.shielded = true;
  }
  return tr;
}

describe('profili dei nemici', () => {
  it('i tre livelli sono validi e vanno dal più facile al più difficile', () => {
    expect(EASY.order).toBeLessThan(MEDIUM.order);
    expect(MEDIUM.order).toBeLessThan(HARD.order);
    // reazione più rapida, mira più precisa, lanci più frequenti, carica più corta
    expect(EASY.reactionS[0]).toBeGreaterThan(MEDIUM.reactionS[1]);
    expect(MEDIUM.reactionS[0]).toBeGreaterThan(HARD.reactionS[1]);
    expect(EASY.aimErrorDeg).toBeGreaterThan(MEDIUM.aimErrorDeg);
    expect(MEDIUM.aimErrorDeg).toBeGreaterThan(HARD.aimErrorDeg);
    expect(EASY.castIntervalS[0]).toBeGreaterThan(MEDIUM.castIntervalS[1]);
    expect(MEDIUM.castIntervalS[0]).toBeGreaterThan(HARD.castIntervalS[1]);
    expect(EASY.windupS).toBeGreaterThan(HARD.windupS);
    expect(EASY.dodgeChance).toBeLessThan(MEDIUM.dodgeChance);
    expect(MEDIUM.dodgeChance).toBeLessThan(HARD.dodgeChance);
    // facile: mai scudo; difficile: para a tempo e combina gelo poi fulmine
    expect(EASY.shieldChance).toBe(0);
    expect(MEDIUM.shieldChance).toBeGreaterThan(0);
    expect(MEDIUM.parry).toBe(false);
    expect(HARD.parry).toBe(true);
    expect(HARD.combo).toEqual({ first: 'frost', then: 'lightning', gapS: expect.any(Number) });
    expect(EASY.combo).toBeNull();
  });

  it('un profilo rotto viene rifiutato', () => {
    expect(enemyProfileSchema.safeParse({ ...easyRaw, reactionS: [0.9, 0.2] }).success).toBe(false);
    expect(enemyProfileSchema.safeParse({ ...easyRaw, spells: [] }).success).toBe(false);
  });
});

describe('cervello dei nemici: reazioni', () => {
  for (const p of LEVELS) {
    it(`${p.id}: non reagisce mai prima del suo tempo di reazione`, () => {
      let reacted = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const tr = reactTo(p, seed, 1.5);
        if (tr.first === null) continue;
        reacted++;
        expect(tr.first).toBeGreaterThanOrEqual(p.reactionS[0] - DT);
        expect(tr.first).toBeLessThanOrEqual(p.reactionS[1] + 2 * DT);
      }
      expect(reacted).toBeGreaterThan(0);
    });
  }

  it('facile: mai lo scudo, schiva di rado (~15%)', () => {
    let dodges = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const tr = reactTo(EASY, seed, 1.5);
      expect(tr.shielded).toBe(false);
      if (tr.dodged) dodges++;
    }
    expect(dodges / 600).toBeGreaterThan(0.08);
    expect(dodges / 600).toBeLessThan(0.22);
  });

  it('facile: contro un colpo veloce reagisce troppo tardi e non fa niente', () => {
    for (let seed = 1; seed <= 200; seed++) expect(reactTo(EASY, seed, 0.2).first).toBeNull();
  });

  it('intermedio: scudo qualche volta, schiva a volte; il difficile difende più spesso', () => {
    const rate = (p: EnemyBrainParams) => {
      let shields = 0;
      let dodges = 0;
      for (let seed = 1; seed <= 600; seed++) {
        const tr = reactTo(p, seed, 1.5);
        if (tr.shielded) shields++;
        if (tr.dodged) dodges++;
      }
      return { shield: shields / 600, any: (shields + dodges) / 600 };
    };
    const mid = rate(MEDIUM);
    const hard = rate(HARD);
    expect(mid.shield).toBeGreaterThan(0.3);
    expect(mid.shield).toBeLessThan(0.5);
    expect(mid.any).toBeGreaterThan(0.6);
    expect(hard.shield).toBeGreaterThan(mid.shield);
    expect(hard.any).toBeGreaterThan(mid.any);
  });

  it('difficile: lo scudo si alza poco prima dell’impatto (parata a tempo), l’intermedio subito', () => {
    const eta = 1.2;
    for (let seed = 1; seed <= 200; seed++) {
      const h = reactTo(HARD, seed, eta);
      if (h.shieldAt !== null) {
        expect(h.shieldAt).toBeGreaterThanOrEqual(eta - ENEMY_PARRY_LEAD_S - 2 * DT);
        expect(h.shieldAt).toBeLessThanOrEqual(eta);
      }
      const m = reactTo(MEDIUM, seed, eta);
      if (m.shieldAt !== null) expect(m.shieldAt).toBeLessThanOrEqual(MEDIUM.reactionS[1] + 2 * DT);
    }
  });
});

describe('cervello dei nemici: mira e lanci', () => {
  it('l’errore di mira segue il livello (deviazione standard in gradi)', () => {
    for (const p of LEVELS) {
      const rng = new Rng(`aim:${p.id}`);
      let sum = 0;
      let sq = 0;
      const n = 6000;
      for (let i = 0; i < n; i++) {
        const deg = (aimError(rng, p.aimErrorDeg) * 180) / Math.PI;
        sum += deg;
        sq += deg * deg;
      }
      const mean = sum / n;
      const sd = Math.sqrt(sq / n - mean * mean);
      expect(Math.abs(mean)).toBeLessThan(p.aimErrorDeg * 0.08);
      expect(sd).toBeGreaterThan(p.aimErrorDeg * 0.92);
      expect(sd).toBeLessThan(p.aimErrorDeg * 1.08);
    }
  });

  for (const p of LEVELS) {
    it(`${p.id}: ogni lancio è preceduto dalla carica visibile`, () => {
      const m = createEnemyMind();
      reviveEnemy(m, 0.5);
      const rng = new Rng(7);
      const out = createEnemyOutput();
      let windupFor = 0;
      let casts = 0;
      let lastCast = -Infinity;
      let minGap = Infinity;
      for (let k = 0; k * DT < 20; k++) {
        thinkEnemy(m, p, input(), rng, out);
        if (out.cast) {
          // il secondo colpo della combo carica la metà
          const needed = (p.combo && out.cast === p.combo.then ? p.windupS * 0.5 : p.windupS) - 2 * DT;
          expect(windupFor).toBeGreaterThanOrEqual(needed);
          expect(out.charge).toBeGreaterThanOrEqual(0);
          expect(out.charge).toBeLessThanOrEqual(1);
          casts++;
          minGap = Math.min(minGap, k * DT - lastCast);
          lastCast = k * DT;
          windupFor = 0;
        } else if (out.windup > 0 || out.spell) windupFor += DT;
        else windupFor = 0;
      }
      expect(casts).toBeGreaterThan(3);
      // cadenza: mai più di un lancio ogni (pausa minima + carica), combo a parte
      if (!p.combo) expect(minGap).toBeGreaterThanOrEqual(p.castIntervalS[0] + p.windupS - 2 * DT);
    });
  }

  it('il facile lancia più di rado del difficile', () => {
    const count = (p: EnemyBrainParams) => {
      const m = createEnemyMind();
      reviveEnemy(m, 0.5);
      const rng = new Rng(11);
      const out = createEnemyOutput();
      let n = 0;
      for (let k = 0; k * DT < 30; k++) {
        thinkEnemy(m, p, input(), rng, out);
        if (out.cast) n++;
      }
      return n;
    };
    expect(count(EASY) * 2).toBeLessThan(count(HARD));
  });

  it('difficile: dopo il gelo arriva subito il fulmine', () => {
    const p: EnemyBrainParams = { ...HARD, spells: [{ id: 'frost', weight: 1, charge: [0.8, 0.8] }] };
    const m = createEnemyMind();
    reviveEnemy(m, 0.2);
    const rng = new Rng(5);
    const out = createEnemyOutput();
    const casts: Array<{ id: string; t: number }> = [];
    for (let k = 0; k * DT < 4; k++) {
      thinkEnemy(m, p, input(), rng, out);
      if (out.cast) casts.push({ id: out.cast, t: k * DT });
    }
    expect(casts[0]?.id).toBe('frost');
    expect(casts[1]?.id).toBe('lightning');
    expect(casts[1]!.t - casts[0]!.t).toBeLessThanOrEqual(HARD.combo!.gapS + HARD.windupS * 0.5 + 3 * DT);
  });

  it('non lancia senza linea di tiro, fuori gittata, da stordito o se non è il suo turno', () => {
    const cases: Array<Partial<EnemyInput>> = [{ los: false }, { playerZ: ENEMY_CAST_RANGE + 5 }, { canCast: false }, { mayAttack: false }, { player: false }];
    for (const c of cases) {
      const m = createEnemyMind();
      reviveEnemy(m, 0.1);
      const out = createEnemyOutput();
      const rng = new Rng(2);
      for (let k = 0; k * DT < 6; k++) {
        thinkEnemy(m, MEDIUM, input(c), rng, out);
        expect(out.cast).toBeNull();
        expect(out.windup).toBe(0);
      }
    }
  });
});

describe('cervello dei nemici: movimento', () => {
  const step = (p: EnemyBrainParams, o: Partial<EnemyInput>, s = 0.5, m = calmMind()): EnemyOutput => {
    const out = createEnemyOutput();
    const rng = new Rng(3);
    for (let k = 0; k * DT < s; k++) thinkEnemy(m, p, input(o), rng, out);
    return out;
  };

  it('lontano si avvicina, troppo vicino arretra', () => {
    const far = step(MEDIUM, { playerZ: 60 });
    expect(far.vz).toBeGreaterThan(0);
    const near = step(MEDIUM, { playerZ: 4 });
    expect(near.vz).toBeLessThan(0);
  });

  it('a distanza di tiro l’intermedio gira attorno, il facile resta fermo', () => {
    const mid = step(MEDIUM, { playerZ: 21 });
    expect(Math.abs(mid.vx)).toBeGreaterThan(MEDIUM.moveSpeed * 0.3);
    const easy = step(EASY, { playerZ: 24 });
    expect(Math.abs(easy.vx)).toBeLessThan(1e-6);
  });

  it('ferito si ritira (se il livello lo prevede)', () => {
    const m = calmMind();
    const out = step(MEDIUM, { playerZ: 20, hpFrac: 0.2 }, 0.3, m);
    expect(m.state).toBe('retreat');
    expect(out.vz).toBeLessThan(0);
    const e = calmMind();
    step(EASY, { playerZ: 20, hpFrac: 0.1 }, 0.3, e);
    expect(e.state).not.toBe('retreat');
  });

  it('senza giocatore pattuglia attorno a casa, piano', () => {
    const m = calmMind();
    const out = createEnemyOutput();
    const rng = new Rng(9);
    let x = 0;
    let z = 0;
    for (let k = 0; k * DT < 30; k++) {
      thinkEnemy(m, MEDIUM, input({ player: false, x, z }), rng, out);
      expect(Math.hypot(out.vx, out.vz)).toBeLessThanOrEqual(MEDIUM.moveSpeed * 0.5 + 1e-6);
      x += out.vx * DT;
      z += out.vz * DT;
    }
    expect(m.state).toBe('patrol');
    expect(Math.hypot(x, z)).toBeLessThan(15);
  });

  it('è deterministico: stesso seme, stessi ingressi → stesse decisioni', () => {
    const run = () => {
      const m = createEnemyMind();
      reviveEnemy(m, 0.4);
      const rng = new Rng('det');
      const out = createEnemyOutput();
      const trace: string[] = [];
      for (let k = 0; k * DT < 12; k++) {
        thinkEnemy(m, HARD, input({ threat: k % 90 === 0, playerZ: 15 + Math.sin(k * 0.01) * 10 }), rng, out);
        trace.push(`${m.state}|${out.vx.toFixed(5)}|${out.vz.toFixed(5)}|${out.cast}|${out.aimYaw.toFixed(6)}|${out.shield}`);
      }
      return trace.join('\n');
    };
    expect(run()).toBe(run());
  });
});

describe('nascita dei nemici', () => {
  it('lontano dal giocatore, fuori dalle strutture, distanziati e dentro il mondo', () => {
    const obstacles = [
      { x: 30, z: 0, radius: 10 },
      { x: -30, z: 10, radius: 8 },
      { x: 0, z: 40, radius: 12 },
    ];
    const others: Array<{ x: number; z: number }> = [];
    const rng = new Rng(4);
    for (let i = 0; i < 4; i++) {
      const out = { x: 0, z: 0 };
      const ok = pickSpawn({ px: 0, pz: 0, minDist: 36, maxDist: 58, limit: 80, obstacles, others }, rng, out);
      expect(ok).toBe(true);
      const d = Math.hypot(out.x, out.z);
      expect(d).toBeGreaterThanOrEqual(36 - 1e-6);
      expect(d).toBeLessThanOrEqual(80 + 1e-6);
      for (const o of obstacles) expect(Math.hypot(out.x - o.x, out.z - o.z)).toBeGreaterThan(o.radius);
      for (const o of others) expect(Math.hypot(out.x - o.x, out.z - o.z)).toBeGreaterThanOrEqual(8);
      others.push(out);
    }
  });

  it('in un mondo piccolo ripiega sul punto più libero invece di fallire', () => {
    const out = { x: 0, z: 0 };
    const ok = pickSpawn({ px: 0, pz: 0, minDist: 36, maxDist: 58, limit: 10, obstacles: [], others: [] }, new Rng(1), out);
    expect(ok).toBe(false);
    expect(Math.hypot(out.x, out.z)).toBeLessThanOrEqual(10 + 1e-6);
  });
});

describe('vita e rinascita del giocatore', () => {
  it('a zero cade, dopo 3 s rinasce e per un attimo non può essere colpito', () => {
    const l = createPlayerLife();
    expect(playerHittable(l)).toBe(true);
    expect(playerFell(l)).toBe(true);
    expect(playerFell(l)).toBe(false);
    expect(playerHittable(l)).toBe(false);
    let t = 0;
    let respawned = false;
    while (!respawned && t < 10) {
      respawned = tickPlayerLife(l, DT);
      t += DT;
    }
    expect(t).toBeGreaterThanOrEqual(PLAYER_RESPAWN_S - DT);
    expect(t).toBeLessThanOrEqual(PLAYER_RESPAWN_S + 2 * DT);
    expect(l.down).toBe(false);
    expect(playerHittable(l)).toBe(false);
    for (let s = 0; s < PLAYER_SPAWN_GRACE_S + 0.1; s += DT) tickPlayerLife(l, DT);
    expect(playerHittable(l)).toBe(true);
  });

  it('rinasce al punto di vista più lontano dai nemici', () => {
    const anchors = [
      { x: 0, z: 0 },
      { x: 50, z: 0 },
      { x: -40, z: 30 },
    ];
    expect(farthestPoint(anchors, [{ x: 2, z: 1 }, { x: -38, z: 28 }])).toBe(1);
    expect(farthestPoint(anchors, [{ x: 48, z: 0 }])).toBe(2);
    expect(farthestPoint(anchors, [])).toBe(0);
  });
});

describe('tattiche dei nemici (Santuario, Cerchio, pugni)', () => {
  it('apre il Santuario con Risonanza piena e vicino; risponde al tuo; pugno solo a portata', async () => {
    const { thinkTactics, createTacticsMind } = await import('../src/combat/enemyAi');
    const { Rng } = await import('../src/kernel/rng');
    const rng = new Rng(7);
    const out = { domain: false, circle: false, melee: false };
    const base = { dist: 8, domainReady: true, inPlayerDomain: false, circleReady: true, canAct: true, dt: 0.1 };
    const m = createTacticsMind();
    let opened = false;
    for (let i = 0; i < 100 && !opened; i++) {
      thinkTactics({ domain: true, melee: 0 }, base, m, rng, out);
      opened = out.domain;
    }
    expect(opened).toBe(true);
    // lontano: niente Santuario
    const m2 = createTacticsMind();
    for (let i = 0; i < 100; i++) {
      thinkTactics({ domain: true, melee: 0 }, { ...base, dist: 40 }, m2, rng, out);
      expect(out.domain).toBe(false);
    }
    // dentro il tuo Santuario senza Risonanza: Cerchio Minimo
    const m3 = createTacticsMind();
    let circled = false;
    for (let i = 0; i < 50 && !circled; i++) {
      thinkTactics({ domain: true, melee: 0 }, { ...base, domainReady: false, inPlayerDomain: true }, m3, rng, out);
      circled = out.circle;
    }
    expect(circled).toBe(true);
    // pugni: mai fuori portata, prima o poi a portata
    const m4 = createTacticsMind();
    let punched = false;
    for (let i = 0; i < 200; i++) {
      thinkTactics({ domain: false, melee: 1 }, { ...base, dist: 1.5 }, m4, rng, out);
      punched ||= out.melee;
      thinkTactics({ domain: false, melee: 1 }, { ...base, dist: 10 }, createTacticsMind(), rng, out);
      expect(out.melee).toBe(false);
    }
    expect(punched).toBe(true);
  });
});
