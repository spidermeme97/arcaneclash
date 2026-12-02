import { describe, expect, it } from 'vitest';
import { connectDuel, type RoomLink } from '../src/net/connect';
import { PEER_PREFIX, PeerLink } from '../src/net/peer';
import { broker } from './helpers/fakePeer';
import type { GamePayload } from '../src/net/protocol';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function record(link: PeerLink) {
  const log: string[] = [];
  const data: GamePayload[] = [];
  link.events = {
    onRoom: (code, i) => log.push(`room:${code}:${i}`),
    onQueued: () => log.push('queued'),
    onPeerJoined: () => log.push('joined'),
    onPeerLeft: () => log.push('left'),
    onError: (c) => log.push(`error:${c}`),
    onPayload: (p) => data.push(p),
  };
  return { log, data };
}

describe('duello diretto (P2P)', () => {
  it('crea, entra, scambia messaggi validati, esce', async () => {
    const f = broker();
    const host = new PeerLink(f, { rand: () => 0.1, timeoutMs: 500 });
    const guest = new PeerLink(f, { timeoutMs: 500 });
    const h = record(host);
    const g = record(guest);
    await host.create();
    const code = h.log[0]!.split(':')[1]!;
    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    await guest.join(code.toLowerCase());
    await wait(10);
    expect(guest.index).toBe(1);
    expect(g.log).toEqual([`room:${code}:1`, 'joined']);
    expect(h.log).toContain('joined');

    host.send({ k: 'rematch' });
    guest.send({ k: 'rel', id: 'x' });
    await wait(5);
    expect(g.data).toEqual([{ k: 'rematch' }]);
    expect(h.data).toEqual([{ k: 'rel', id: 'x' }]);

    guest.close();
    await wait(5);
    expect(h.log.slice(-2)).toEqual(['left', `room:${code}:0`]);
    host.close();
  });

  it('scarta i messaggi malformati', async () => {
    const f = broker();
    const host = new PeerLink(f, { timeoutMs: 500 });
    const h = record(host);
    await host.create();
    const code = h.log[0]!.split(':')[1]!;
    const intruder = f();
    await wait(1);
    const c = intruder.connect(PEER_PREFIX + code);
    await wait(5);
    c.send('{"k":"hit","dmg":9999}');
    c.send('non json');
    c.send({ k: 'rematch' });
    await wait(5);
    expect(h.data).toEqual([]);
  });

  it('stanza inesistente e stanza piena', async () => {
    const f = broker();
    const lost = new PeerLink(f, { timeoutMs: 200 });
    const l = record(lost);
    await lost.join('ZZZZ');
    expect(l.log).toEqual(['error:room-not-found']);

    const host = new PeerLink(f, { timeoutMs: 500 });
    const h = record(host);
    await host.create();
    const code = h.log[0]!.split(':')[1]!;
    await new PeerLink(f, { timeoutMs: 500 }).join(code);
    const third = new PeerLink(f, { timeoutMs: 500 });
    const t3 = record(third);
    await third.join(code);
    expect(t3.log).toEqual(['error:room-full']);
  });

  it('partita rapida: il primo aspetta, il secondo entra', async () => {
    const f = broker();
    const a = new PeerLink(f, { timeoutMs: 200 });
    const b = new PeerLink(f, { timeoutMs: 200 });
    const ra = record(a);
    const rb = record(b);
    await a.quick();
    expect(a.index).toBe(0);
    await b.quick();
    await wait(10);
    expect(b.index).toBe(1);
    expect(rb.log).toContain('joined');
    expect(ra.log).toContain('joined');
  });
});

describe('scelta del trasporto', () => {
  const fake = (name: string) => ({ name }) as unknown as RoomLink;
  it('usa il server se risponde, altrimenti il P2P', async () => {
    const server = fake('server');
    const p2p = fake('p2p');
    expect(await connectDuel({ transport: 'auto', server: async () => server, p2p: async () => p2p })).toBe(server);
    expect(await connectDuel({ transport: 'auto', server: () => Promise.reject(new Error('x')), p2p: async () => p2p })).toBe(p2p);
    expect(await connectDuel({ transport: 'p2p', server: async () => server, p2p: async () => p2p })).toBe(p2p);
  });
});
