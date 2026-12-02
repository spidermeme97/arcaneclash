import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../src/kernel/events';
import { GameLoop } from '../src/kernel/loop';
import { PluginManager, resolveOrder, definePlugin } from '../src/kernel/plugins';
import { ServiceRegistry, serviceKey } from '../src/kernel/services';
import { Rng } from '../src/kernel/rng';
import { log } from '../src/kernel/log';

log.level = 'error';

describe('EventBus', () => {
  it('consegna, disiscrive, once', () => {
    const bus = new EventBus<{ a: number }>();
    const got: number[] = [];
    const off = bus.on('a', (v) => got.push(v));
    bus.once('a', (v) => got.push(v * 10));
    bus.emit('a', 1);
    bus.emit('a', 2);
    off();
    bus.emit('a', 3);
    expect(got).toEqual([1, 10, 2]);
  });

  it('un handler che lancia non blocca gli altri', () => {
    const bus = new EventBus<{ a: number }>();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let ok = false;
    bus.on('a', () => {
      throw new Error('rotto');
    });
    bus.on('a', () => (ok = true));
    bus.emit('a', 1);
    expect(ok).toBe(true);
    spy.mockRestore();
  });
});

describe('GameLoop', () => {
  it('esegue passi fissi in base al tempo reale', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60, maxSubSteps: 4 });
    let fixed = 0;
    let frames = 0;
    loop.add({ id: 'x', phase: 'gameplay', fixedUpdate: () => fixed++, update: () => frames++ });
    loop.advance(1 / 30);
    expect(fixed).toBe(2);
    expect(frames).toBe(1);
  });

  it('limita i sotto-passi (niente spirale della morte)', () => {
    const loop = new GameLoop({ fixedDt: 1 / 60, maxSubSteps: 3 });
    let fixed = 0;
    loop.add({ id: 'x', phase: 'physics', fixedUpdate: () => fixed++ });
    loop.advance(0.25);
    expect(fixed).toBe(3);
    expect(loop.overloadedFrames).toBe(1);
  });

  it('in pausa non simula ma presenta', () => {
    const loop = new GameLoop();
    let fixed = 0;
    let frames = 0;
    loop.add({ id: 'x', phase: 'presentation', update: () => frames++ });
    loop.add({ id: 'y', phase: 'gameplay', fixedUpdate: () => fixed++ });
    loop.paused = true;
    loop.advance(0.1);
    expect(fixed).toBe(0);
    expect(frames).toBe(1);
  });

  it('ordina per fase e isola i sistemi che lanciano', () => {
    const loop = new GameLoop();
    const order: string[] = [];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loop.add({ id: 'pres', phase: 'presentation', update: () => order.push('pres') });
    loop.add({ id: 'boom', phase: 'gameplay', update: () => { throw new Error('x'); } });
    loop.add({ id: 'inp', phase: 'input', update: () => order.push('inp') });
    loop.advance(0);
    expect(order).toEqual(['inp', 'pres']);
  });
});

describe('Plugin', () => {
  it('ordine topologico e dipendenze mancanti/circolari', () => {
    const a = definePlugin<null>({ id: 'a', dependsOn: ['b'], setup: () => {} });
    const b = definePlugin<null>({ id: 'b', setup: () => {} });
    expect(resolveOrder([a, b]).map((p) => p.id)).toEqual(['b', 'a']);
    expect(() => resolveOrder([definePlugin<null>({ id: 'x', dependsOn: ['y'], setup: () => {} })])).toThrow(/non esiste/);
    const c1 = definePlugin<null>({ id: 'c1', dependsOn: ['c2'], setup: () => {} });
    const c2 = definePlugin<null>({ id: 'c2', dependsOn: ['c1'], setup: () => {} });
    expect(() => resolveOrder([c1, c2])).toThrow(/circolare/);
  });

  it('un plugin opzionale che fallisce non ferma il gioco, ma salta i dipendenti', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pm = new PluginManager<null>();
    const ran: string[] = [];
    await pm.setupAll(
      [
        definePlugin<null>({ id: 'cam', optional: true, setup: () => { throw new Error('niente webcam'); } }),
        definePlugin<null>({ id: 'gesti', dependsOn: ['cam'], setup: () => void ran.push('gesti') }),
        definePlugin<null>({ id: 'core', setup: () => void ran.push('core') }),
      ],
      null,
    );
    expect(ran).toEqual(['core']);
    expect(pm.failed.has('cam')).toBe(true);
    expect(pm.failed.has('gesti')).toBe(true);
  });
});

describe('ServiceRegistry e Rng', () => {
  it('errore chiaro per servizio mancante', () => {
    const s = new ServiceRegistry();
    const k = serviceKey<number>('n');
    expect(() => s.get(k)).toThrow(/non registrato/);
    s.register(k, 3);
    expect(s.get(k)).toBe(3);
  });

  it('Rng deterministico con lo stesso seed', () => {
    const a = new Rng('ciao');
    const b = new Rng('ciao');
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
    expect(new Rng('x').next()).not.toBe(new Rng('y').next());
  });
});
