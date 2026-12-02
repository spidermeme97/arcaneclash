import { describe, expect, it } from 'vitest';
import { connectDuel, type RoomLink } from '../src/net/connect';
import { PEER_PREFIX, PeerLink, type PeerConn, type PeerFactory, type PeerNode } from '../src/net/peer';
import type { GamePayload } from '../src/net/protocol';

// Finto broker PeerJS in memoria: registra gli id e collega due nodi con una coppia di connessioni.
type Handler = (...args: never[]) => void;
class Emitter {
  private hs = new Map<string, Handler[]>();
  on(ev: string, cb: Handler): void {
    this.hs.set(ev, [...(this.hs.get(ev) ?? []), cb]);
  }
  emit(ev: string, ...args: unknown[]): void {
    for (const h of this.hs.get(ev) ?? []) h(...(args as never[]));
  }
}

class FakeConn extends Emitter implements PeerConn {
  open = false;
  other: FakeConn | null = null;
  send(data: unknown): void {
    const o = this.other;
    if (this.open && o) queueMicrotask(() => o.emit('data', data));
  }
  close(): void {
    if (!this.open && !this.other) return;
    const o = this.other;
    this.open = false;
    this.other = null;
    this.emit('close');
    if (o) o.close();
  }
}

function broker(): PeerFactory {
  const nodes = new Map<string, FakeNode>();
  let n = 0;
  class FakeNode extends Emitter implements PeerNode {
    constructor(readonly id: string) {
      super();
      queueMicrotask(() => {
        if (nodes.has(id)) return this.emit('error', { type: 'unavailable-id' });
        nodes.set(id, this);
        this.emit('open', id);
      });
    }
    connect(id: string): PeerConn {
      const mine = new FakeConn();
      queueMicrotask(() => {
        const target = nodes.get(id);
        if (!target) return this.emit('error', { type: 'peer-unavailable' });
        const theirs = new FakeConn();
        mine.other = theirs;
        theirs.other = mine;
        target.emit('connection', theirs);
        mine.open = theirs.open = true;
        theirs.emit('open');
        mine.emit('open');
      });
      return mine;
    }
    destroy(): void {
      if (nodes.get(this.id) === this) nodes.delete(this.id);
    }
  }
  return (id) => new FakeNode(id ?? `anon-${n++}`);
}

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
