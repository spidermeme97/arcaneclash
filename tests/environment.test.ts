import { describe, expect, it } from 'vitest';
import { groundReaction } from '../src/combat';

describe('Reazioni con l’ambiente', () => {
  it('elemento × terreno', () => {
    expect(groundReaction('frost', 0.8, true)).toBe('steam');
    expect(groundReaction('frost', 0, true)).toBe('none');
    expect(groundReaction('lightning', 0.8, true)).toBe('conduct');
    expect(groundReaction('fire', 0, true)).toBe('kindle');
    expect(groundReaction('fire', 0.9, true)).toBe('none');
    expect(groundReaction('lightning', 1, false)).toBe('none');
  });
});
