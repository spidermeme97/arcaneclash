import { describe, expect, it } from 'vitest';
import { LINE_MAX, MAX_TOASTS, ToastQueue, firstClause, planToast } from '../src/systems/ui/toastPlan';

describe('avvisi (toast)', () => {
  it('i testi corti restano interi e durano 2-4 s', () => {
    expect(planToast('Link copiato')).toEqual({ line: 'Link copiato', full: null, ms: 2500 });
    expect(planToast('x', { ms: 9000 }).ms).toBe(4000);
    expect(planToast('x', { ms: 500 }).ms).toBe(2000);
    expect(planToast('link', { ms: 15000 }).ms).toBe(15000);
  });

  it('i testi lunghi diventano una riga che si apre al tocco', () => {
    const long = 'Corpo a corpo: T o tasto centrale (con le mani: pugno chiuso spinto verso la webcam) · ripremi al momento giusto per la Scintilla · B cambia arma';
    const p = planToast(long, { ms: 6000 });
    expect(p.line.length).toBeLessThanOrEqual(LINE_MAX);
    expect(p.full).toBe(long);
    expect(p.ms).toBe(5000);
    expect(planToast(long, { short: 'Nuovo: corpo a corpo' }).line).toBe('Nuovo: corpo a corpo');
  });

  it('prima frase se c’è, altrimenti taglio alla parola', () => {
    expect(firstClause('Poca luce davanti a te. Accendi una luce e prova uno sfondo più semplice per favore grazie mille.')).toBe('Poca luce davanti a te.');
    const cut = firstClause('parola '.repeat(30));
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(LINE_MAX);
  });

  it('niente doppioni e al massimo due insieme', () => {
    const q = new ToastQueue<string>();
    expect(q.push('a', () => 'A').isNew).toBe(true);
    const again = q.push('a', () => 'A2');
    expect(again).toMatchObject({ item: 'A', count: 2, isNew: false });
    q.push('b', () => 'B');
    const third = q.push('c', () => 'C');
    expect(third.evicted).toEqual(['A']);
    expect(q.size).toBe(MAX_TOASTS);
    q.remove('B');
    expect(q.size).toBe(1);
  });
});
