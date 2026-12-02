import { describe, expect, it } from 'vitest';
import { spellSchema, themeSchema, worldSchema, type EffectSpec } from '../src/sdk';
import { EffectRegistry } from '../src/gameplay/effects/registry';
import { ALL_PRIMITIVES } from '../src/gameplay/effects/primitives';
import { ARCANA_PRIMITIVES } from '../src/gameplay/effects/arcana';
import { BUILDERS } from '../src/systems/worldgen/builders/structures';
import { Rng } from '../src/kernel/rng';

const spells = import.meta.glob('../content/spells/*.ts', { eager: true, import: 'default' });
const themes = import.meta.glob('../content/themes/*.ts', { eager: true, import: 'default' });
const worlds = import.meta.glob('../content/worlds/*.ts', { eager: true, import: 'default' });

const effects = new EffectRegistry();
for (const p of [...ALL_PRIMITIVES, ...ARCANA_PRIMITIVES]) effects.register(p as never);

describe('contenuti', () => {
  it.each(Object.entries(spells))('incantesimo %s valido', (_path, s) => {
    const r = spellSchema.safeParse(s);
    expect(r.success, JSON.stringify(!r.success && r.error.issues)).toBe(true);
    expect(effects.validate((s as { effects: EffectSpec[] }).effects)).toBeNull();
  });

  it('slot degli incantesimi unici per modalità', () => {
    for (const mode of ['sandbox', 'duel'] as const) {
      const list = Object.values(spells).map((s) => spellSchema.parse(s)).filter((s) => s.modes.includes(mode));
      const slots = list.map((s) => s.slot);
      expect(new Set(slots).size).toBe(slots.length);
    }
  });

  it.each(Object.entries(themes))('tema %s valido', (_p, t) => {
    const r = themeSchema.safeParse(t);
    expect(r.success, JSON.stringify(!r.success && r.error.issues)).toBe(true);
  });

  it.each(Object.entries(worlds))('mondo %s valido e con builder esistenti', (_p, w) => {
    const parsed = worldSchema.parse(w);
    const ids = new Set(BUILDERS.map((b) => b.id));
    for (const s of parsed.structures) expect(ids.has(s.builder)).toBe(true);
  });

  it('un effetto sconosciuto produce un errore leggibile', () => {
    expect(effects.validate([{ type: 'meteora' }])).toMatch(/sconosciuta/);
    expect(effects.validate([{ type: 'explosion', radius: 'tanto' }])).toMatch(/explosion/);
    expect(effects.validate([{ type: 'projectile', speed: 10, onImpact: [{ type: 'boh' }] }])).toMatch(/onImpact/);
  });
});

describe('builder delle strutture', () => {
  it.each(BUILDERS.map((b) => [b.id, b] as const))('%s produce pezzi validi', (_id, b) => {
    const pieces = b.build({}, new Rng(1));
    expect(pieces.length).toBeGreaterThan(10);
    expect(pieces.length).toBeLessThan(1200);
    for (const p of pieces) {
      expect([...p.pos, ...p.size].every(Number.isFinite)).toBe(true);
      expect(p.size.every((v) => v > 0)).toBe(true);
      expect(p.pos[1] - p.size[1] / 2).toBeGreaterThan(-0.05);
    }
  });

  it('deterministici: stesso seed, stessi pezzi', () => {
    const a = BUILDERS[0]!.build({}, new Rng('s'));
    const b = BUILDERS[0]!.build({}, new Rng('s'));
    expect(a).toEqual(b);
  });
});
