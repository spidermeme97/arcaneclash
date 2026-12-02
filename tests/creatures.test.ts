// Creature della sandbox: cervello (puro, deterministico) e contenuti.
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/kernel/rng';
import {
  CREATURE_CHARGE_S,
  chargeLanded,
  createMind,
  setDead,
  thinkCreature,
  type BrainInput,
  type BrainOutput,
  type CreatureBrainParams,
} from '../src/combat';
import { creatureSchema, worldSchema } from '../src/sdk';

const HERD: CreatureBrainParams = { behavior: 'herd', walkSpeed: 1.3, runSpeed: 6.5, chargeSpeed: 8, alertRadius: 0, angerToCharge: 1.7, wanderRadius: 12 };
const SHY: CreatureBrainParams = { behavior: 'skittish', walkSpeed: 1.6, runSpeed: 9, chargeSpeed: 0, alertRadius: 13, angerToCharge: 0, wanderRadius: 16 };
const GIANT: CreatureBrainParams = { behavior: 'giant', walkSpeed: 1, runSpeed: 1, chargeSpeed: 0, alertRadius: 0, angerToCharge: 0, wanderRadius: 18 };

function input(o: Partial<BrainInput> = {}): BrainInput {
  return { x: 0, z: 0, homeX: 0, homeZ: 0, playerX: 0, playerZ: 20, player: true, hurt: false, alarmed: false, dt: 1 / 60, ...o };
}
const out = (): BrainOutput => ({ vx: 0, vz: 0, charging: false });

/** Fa pensare la creatura per `s` secondi; ritorna l'ultima uscita. */
function run(m: ReturnType<typeof createMind>, p: CreatureBrainParams, s: number, o: Partial<BrainInput> = {}, rng = new Rng(1)): BrainOutput {
  const r = out();
  for (let t = 0; t < s; t += 1 / 60) thinkCreature(m, p, input(o), rng, r);
  return r;
}

describe('cervello delle creature', () => {
  it('a riposo vaga attorno a casa, al passo', () => {
    const m = createMind();
    let maxSpeed = 0;
    const rng = new Rng(3);
    const r = out();
    for (let t = 0; t < 30; t += 1 / 60) {
      thinkCreature(m, HERD, input(), rng, r);
      maxSpeed = Math.max(maxSpeed, Math.hypot(r.vx, r.vz));
    }
    expect(maxSpeed).toBeCloseTo(HERD.walkSpeed, 5);
    expect(Math.hypot(m.tx, m.tz)).toBeLessThanOrEqual(HERD.wanderRadius + 1e-6);
  });

  it('colpita una volta, scappa dal giocatore di corsa', () => {
    const m = createMind();
    const r = out();
    // giocatore a nord (z+): deve scappare verso sud
    thinkCreature(m, HERD, input({ hurt: true, playerZ: 10 }), new Rng(1), r);
    expect(m.state).toBe('flee');
    expect(r.vz).toBeLessThan(0);
    expect(Math.hypot(r.vx, r.vz)).toBeCloseTo(HERD.runSpeed, 5);
    expect(r.charging).toBe(false);
  });

  it('colpita di nuovo poco dopo, il bufalo carica il giocatore; dopo il contatto riprende fiato', () => {
    const m = createMind();
    const rng = new Rng(1);
    const r = out();
    thinkCreature(m, HERD, input({ hurt: true, playerZ: 10 }), rng, r);
    run(m, HERD, 1, { playerZ: 10 }, rng);
    thinkCreature(m, HERD, input({ hurt: true, playerZ: 10 }), rng, r);
    expect(m.state).toBe('charge');
    expect(r.charging).toBe(true);
    expect(r.vz).toBeGreaterThan(0); // verso il giocatore
    expect(Math.hypot(r.vx, r.vz)).toBeCloseTo(HERD.chargeSpeed, 5);
    chargeLanded(m);
    expect(m.state).toBe('recover');
    expect(run(m, HERD, 0.5, { playerZ: 10 }, rng).charging).toBe(false);
  });

  it('la carica finisce da sola anche se non prende il giocatore', () => {
    const m = createMind();
    const rng = new Rng(1);
    thinkCreature(m, HERD, input({ hurt: true }), rng, out());
    thinkCreature(m, HERD, input({ hurt: true }), rng, out());
    expect(m.state).toBe('charge');
    run(m, HERD, CREATURE_CHARGE_S + 0.1, {}, rng);
    expect(m.state).not.toBe('charge');
  });

  it('la rabbia passa: due colpi lontani nel tempo non fanno caricare', () => {
    const m = createMind();
    const rng = new Rng(1);
    thinkCreature(m, HERD, input({ hurt: true }), rng, out());
    run(m, HERD, 20, {}, rng);
    thinkCreature(m, HERD, input({ hurt: true }), rng, out());
    expect(m.state).toBe('flee');
  });

  it('il branco in allarme scappa anche senza essere colpito', () => {
    const m = createMind();
    const r = out();
    thinkCreature(m, HERD, input({ alarmed: true, playerZ: 10 }), new Rng(1), r);
    expect(m.state).toBe('flee');
    expect(r.vz).toBeLessThan(0);
  });

  it('il cervo scappa appena il giocatore si avvicina, non se è lontano', () => {
    const near = createMind();
    thinkCreature(near, SHY, input({ playerZ: 8 }), new Rng(1), out());
    expect(near.state).toBe('flee');
    const far = createMind();
    thinkCreature(far, SHY, input({ playerZ: 30 }), new Rng(1), out());
    expect(far.state).not.toBe('flee');
  });

  it('il gigante non scappa e non carica', () => {
    const m = createMind();
    const r = out();
    for (let i = 0; i < 5; i++) thinkCreature(m, GIANT, input({ hurt: true, playerZ: 3 }), new Rng(1), r);
    expect(['idle', 'wander']).toContain(m.state);
    expect(r.charging).toBe(false);
  });

  it('una creatura abbattuta sta ferma finché non ricompare', () => {
    const m = createMind();
    setDead(m, true);
    const r = run(m, HERD, 2, { hurt: true });
    expect(r.vx).toBe(0);
    expect(r.vz).toBe(0);
    setDead(m, false);
    expect(m.state).toBe('idle');
  });

  it('deterministico: stesso seme, stesse scelte', () => {
    const a = createMind();
    const b = createMind();
    const ra = run(a, SHY, 12, { playerZ: 40 }, new Rng('x'));
    const rb = run(b, SHY, 12, { playerZ: 40 }, new Rng('x'));
    expect(ra).toEqual(rb);
    expect(a).toEqual(b);
  });
});

const creatures = import.meta.glob('../content/creatures/*.ts', { eager: true, import: 'default' });
const worlds = import.meta.glob('../content/worlds/*.ts', { eager: true, import: 'default' });

describe('contenuti delle creature', () => {
  it.each(Object.entries(creatures))('%s valida', (_p, c) => {
    const r = creatureSchema.safeParse(c);
    expect(r.success, JSON.stringify(!r.success && r.error.issues)).toBe(true);
  });

  it('i mondi usano solo creature che esistono', () => {
    const ids = new Set(Object.values(creatures).map((c) => creatureSchema.parse(c).id));
    for (const w of Object.values(worlds)) {
      for (const g of worldSchema.parse(w).creatures) expect(ids.has(g.kind)).toBe(true);
    }
  });
});

describe('danno da caduta', () => {
  it('atterrare piano non fa male, cadere da in alto sì (di più se più veloce)', async () => {
    const { fallDamage, CREATURE_FALL_SAFE } = await import('../src/combat');
    expect(fallDamage(0)).toBe(0);
    expect(fallDamage(-CREATURE_FALL_SAFE)).toBe(0);
    expect(fallDamage(-12)).toBeGreaterThan(0);
    expect(fallDamage(-20)).toBeGreaterThan(fallDamage(-12));
  });
});

describe('danno dei campi di forza', () => {
  it('proporzionale alla spinta ricevuta, mai negativo', async () => {
    const { fieldDamage } = await import('../src/combat');
    expect(fieldDamage(0)).toBe(0);
    expect(fieldDamage(-3)).toBe(0);
    expect(fieldDamage(20)).toBeGreaterThan(fieldDamage(5));
  });
});
