import { describe, expect, it } from 'vitest';
import { iconSvg } from '../src/systems/ui/icons';
import { props } from '../src/adapters/render/props';

describe('icone vettoriali', () => {
  it('hanno un SVG per ogni incantesimo di base', () => {
    for (const id of ['fireball', 'lightning', 'wind', 'frost', 'singularity', 'tornado', 'growth', 'time', 'ward', 'arc', 'shockwave']) {
      expect(iconSvg(id)).toMatch(/^<svg [^>]*viewBox="0 0 512 512"/);
    }
    // le icone del menu restano a tratto su 24×24
    expect(iconSvg('restart')).toMatch(/^<svg [^>]*viewBox="0 0 24 24"/);
  });
  it('restituiscono null per un id sconosciuto (si usa il simbolo del contenuto)', () => {
    expect(iconSvg('nope')).toBeNull();
  });
});

describe('libreria modelli', () => {
  it('senza file caricato è vuota e il mondo resta procedurale', () => {
    expect(props.loaded).toBe(false);
    expect(props.get('commontree-1')).toBeNull();
    expect(props.family('commontree')).toEqual([]);
  });
});

describe('icone delle meccaniche e delle armi', () => {
  it('ogni arma e ogni meccanica ha un SVG (niente emoji)', () => {
    for (const id of ['domain', 'minimal-circle', 'melee', 'chant', 'breath', 'bare-hands', 'granite-gauntlet', 'pilgrim-chain', 'void-blade']) {
      expect(iconSvg(id)).toMatch(/^<svg /);
    }
  });
});
