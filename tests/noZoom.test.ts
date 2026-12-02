import { describe, expect, it } from 'vitest';
import { DOUBLE_TAP_MS, isGameSurface, lockPageZoom, type ZoomGuardTarget } from '../src/systems/input/noZoom';

class FakeTarget implements ZoomGuardTarget {
  fns = new Map<string, (e: Event) => void>();
  addEventListener(type: string, fn: (e: Event) => void, opts?: AddEventListenerOptions): void {
    expect(opts?.passive).toBe(false);
    this.fns.set(type, fn);
  }
  removeEventListener(type: string): void {
    this.fns.delete(type);
  }
  fire(type: string, init: { timeStamp?: number; target?: unknown; touches?: unknown[] } = {}): boolean {
    let prevented = false;
    const e = { timeStamp: init.timeStamp ?? 0, target: init.target ?? null, touches: init.touches, preventDefault: () => (prevented = true) } as unknown as Event;
    this.fns.get(type)?.(e);
    return prevented;
  }
}

describe('niente zoom sui telefoni', () => {
  const game = { game: true };
  const menu = { menu: true };
  const isGame = (t: EventTarget | null) => t === (game as unknown);

  it('blocca il pizzico di Safari e il doppio clic sempre', () => {
    const t = new FakeTarget();
    lockPageZoom(t, isGame);
    expect(t.fire('gesturestart')).toBe(true);
    expect(t.fire('gesturechange')).toBe(true);
    expect(t.fire('dblclick', { target: menu })).toBe(true);
  });

  it('doppio tocco veloce: bloccato in gioco, libero nei menu; tocchi lenti mai bloccati', () => {
    const t = new FakeTarget();
    lockPageZoom(t, isGame);
    expect(t.fire('touchend', { timeStamp: 1000, target: game })).toBe(false);
    expect(t.fire('touchend', { timeStamp: 1000 + DOUBLE_TAP_MS - 50, target: game })).toBe(true);
    expect(t.fire('touchend', { timeStamp: 3000, target: game })).toBe(false);
    expect(t.fire('touchend', { timeStamp: 3100, target: menu })).toBe(false);
  });

  it('più dita in gioco: niente pizzico; un dito o i menu scorrono liberi', () => {
    const t = new FakeTarget();
    const off = lockPageZoom(t, isGame);
    expect(t.fire('touchmove', { target: game, touches: [1, 2] })).toBe(true);
    expect(t.fire('touchmove', { target: game, touches: [1] })).toBe(false);
    expect(t.fire('touchmove', { target: menu, touches: [1, 2] })).toBe(false);
    off();
    expect(t.fns.size).toBe(0);
  });
});

describe('superfici di gioco', () => {
  /** elemento finto: closest risponde in base agli antenati dichiarati */
  const el = (...ancestors: string[]) =>
    ({ closest: (sel: string) => (sel.split(',').some((s) => ancestors.includes(s.trim())) ? {} : null) }) as unknown as Element;

  it('i comandi del HUD sono di gioco, i menu e il pannello di fine partita no', () => {
    expect(isGameSurface(el('.hud'))).toBe(true);
    expect(isGameSurface(el('.touch-ui'))).toBe(true);
    expect(isGameSurface(el('.screens', '#app'))).toBe(false);
    // Rivincita toccata due volte di fila deve ricevere il click
    expect(isGameSurface(el('.match-end', '.hud'))).toBe(false);
    expect(isGameSurface(null)).toBe(false);
  });
});
