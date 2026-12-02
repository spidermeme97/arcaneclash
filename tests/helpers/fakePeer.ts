// Finto broker PeerJS in memoria (per i test del collegamento diretto).
import type { PeerConn, PeerFactory, PeerNode } from '../../src/net/peer';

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

export class FakeConn extends Emitter implements PeerConn {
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

export function broker(): PeerFactory {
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

