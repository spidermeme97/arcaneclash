// Magie del grimorio esteso: contenuti, primitive pure, bot e scelte rapide.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { playerClassSchema, spellSchema, type PlayerClassDefinition, type SpellDefinition } from '../src/sdk';
import { steerToward } from '../src/gameplay/effects/primitives';
import { THRESHOLD_STOP_SPEED, thresholdDamping } from '../src/gameplay/effects/arcana';
import { grimoirePool, grimoirePresets, isGrimoireSpell } from '../src/gameplay/grimoire/grimoire';
import { DEFAULT_BOT_SPELLS, botSpellsFrom, pickBotSpell } from '../src/gameplay/modes/duel/bot';
import { GRIMOIRE_LIMITS, grimoireCost } from '../src/combat';
import { iconSvg } from '../src/systems/ui/icons';

const spells: SpellDefinition[] = Object.values(import.meta.glob('../content/spells/*.ts', { eager: true, import: 'default' })).map((s) => spellSchema.parse(s));
const classes: PlayerClassDefinition[] = Object.values(import.meta.glob('../content/classes/*.ts', { eager: true, import: 'default' })).map((c) => playerClassSchema.parse(c));
const NEW = ['crimson', 'threshold', 'cleave', 'blades', 'bind', 'swap', 'hound', 'nail'];

describe('magie nuove', () => {
  it('ci sono tutte, con icona disegnata, costo e duello', () => {
    for (const id of NEW) {
      const s = spells.find((x) => x.id === id);
      expect(s, id).toBeDefined();
      expect(iconSvg(s!.icon), `${id}: icona`).not.toBeNull();
      expect(s!.cost).toBeGreaterThanOrEqual(1);
      expect(s!.modes).toContain('duel');
    }
  });

  it('Tornado, Singolarità e Scudo ora valgono anche nel duello; nel duello fanno danno', () => {
    for (const id of ['tornado', 'singularity', 'ward']) expect(spells.find((s) => s.id === id)!.modes).toEqual(['sandbox', 'duel']);
  });

  it('ogni magia sceglibile ha un costo da 1 a 3; i posizioni nella barra non si ripetono', () => {
    const pool = spells.filter(isGrimoireSpell);
    for (const s of pool) expect([1, 2, 3]).toContain(s.cost);
    const slots = pool.map((s) => s.slot);
    expect(new Set(slots).size).toBe(slots.length);
  });
});

describe('primitive pure', () => {
  it('inseguimento: gira verso il bersaglio di al massimo `turn`, stessa velocità', () => {
    const vel = new THREE.Vector3(10, 0, 0);
    steerToward(vel, new THREE.Vector3(), new THREE.Vector3(0, 0, 10), 0.3);
    expect(vel.length()).toBeCloseTo(10, 5);
    expect(Math.atan2(vel.z, vel.x)).toBeCloseTo(0.3, 3);
    // turn grande: punta dritto al bersaglio
    steerToward(vel, new THREE.Vector3(), new THREE.Vector3(0, 0, 10), 10);
    expect(vel.x).toBeCloseTo(0, 5);
    expect(vel.z).toBeCloseTo(10, 5);
  });

  it('Soglia: frena di più al centro e ferma un proiettile prima che arrivi', () => {
    expect(thresholdDamping(1, 5, 0.1)).toBeLessThan(thresholdDamping(0, 5, 0.1));
    expect(thresholdDamping(0.5, 5, 0)).toBe(1);
    // anche il proiettile più veloce (Sfera Cremisi carica, ~58 m/s) si spegne prima di arrivare al centro
    let v = 58;
    let d = 4.5;
    const dt = 1 / 60;
    while (d > 0 && v >= THRESHOLD_STOP_SPEED) {
      d -= v * dt;
      v *= thresholdDamping(1 - Math.max(0, d) / 4.5, 8, dt);
    }
    // si spegne fuori dal corpo del mago (raggio ~0,45 m)
    expect(d).toBeGreaterThan(0.6);
  });
});

describe('grimorio: scelte rapide e bot', () => {
  const pool = grimoirePool(spells);
  it('Arco e Battito (solo gesto) non si scelgono: restano sempre attivi', () => {
    expect(pool.some((s) => s.id === 'arc' || s.id === 'shockwave')).toBe(false);
  });

  it('le classi diventano scelte rapide valide, entro i punti', () => {
    const presets = grimoirePresets(classes, pool);
    expect(presets.map((p) => p.id).sort()).toEqual(['brawler', 'marksman', 'warden']);
    for (const p of presets) {
      expect(grimoireCost(p.grimoire, pool)).toBeLessThanOrEqual(GRIMOIRE_LIMITS.budget);
      expect(p.grimoire.main.length).toBe(GRIMOIRE_LIMITS.main);
    }
  });

  it('il bot usa solo magie a raggio non canalizzate e sceglie con i pesi', () => {
    const info = spells.map((d) => ({ id: d.id, castMode: d.cast.mode, aim: d.aim.kind, effectTypes: d.effects.map((e) => e.type) }));
    const ids = botSpellsFrom(info).map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(['fireball', 'lightning', 'frost', 'crimson', 'cleave', 'hound']));
    for (const no of ['tornado', 'swap', 'nail', 'threshold', 'bind', 'blades', 'singularity']) expect(ids).not.toContain(no);
    expect(pickBotSpell(DEFAULT_BOT_SPELLS, 0).id).toBe('fireball');
    expect(pickBotSpell(DEFAULT_BOT_SPELLS, 0.99).id).toBe('frost');
    expect(pickBotSpell([], 0.5).id).toBe('lightning');
  });
});
