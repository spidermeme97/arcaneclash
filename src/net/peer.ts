// Duello diretto tra due browser (WebRTC, PeerJS) quando non c'è il server del duello,
// per esempio sulla versione statica di GitHub Pages. Il broker pubblico di PeerJS serve
// solo a far incontrare i due browser; poi i messaggi viaggiano direttamente tra loro.
//
//  · Crea una stanza: chi crea registra l'id "arcaneclash-<CODICE>" ed è l'host (indice 0).
//  · Entra: l'ospite si collega a quell'id (indice 1).
//  · Partita rapida: pochi "posti" fissi; si prova a entrare in uno, se è vuoto lo si occupa.
//
// Tutto ciò che arriva dall'altro browser passa da gamePayload (Zod), come col server.
import { log } from '../kernel/log';
import { makeRoomCode } from './code';
import { gamePayload, type GamePayload } from './protocol';
import type { DuelLink, DuelLinkEvents } from './link';

export const PEER_PREFIX = 'arcaneclash-';
export const QUICK_SLOTS = 4;

/** Il minimo di PeerJS che usiamo: così i test usano un finto broker in memoria. */
export interface PeerConn {
  readonly open: boolean;
  send(data: unknown): void;
  close(): void;
  on(ev: 'open' | 'close', cb: () => void): void;
  on(ev: 'data', cb: (data: unknown) => void): void;
  on(ev: 'error', cb: (err: unknown) => void): void;
}
export interface PeerNode {
  on(ev: 'open', cb: (id: string) => void): void;
  on(ev: 'connection', cb: (conn: PeerConn) => void): void;
  on(ev: 'error', cb: (err: { type?: string }) => void): void;
  connect(id: string): PeerConn;
  destroy(): void;
}
/** Crea un nodo con l'id dato (o uno casuale se assente). */
export type PeerFactory = (id?: string) => PeerNode;

/** broker: di default quello pubblico di PeerJS; per i test o un broker proprio si passano host/porta. */
export async function peerjsFactory(broker: { host?: string; port?: number; path?: string; secure?: boolean } = {}): Promise<PeerFactory> {
  const { Peer } = await import('peerjs');
  const opts = { debug: 0, ...broker };
  return (id) => (id ? new Peer(id, opts) : new Peer(opts)) as unknown as PeerNode;
}

/** Apre un nodo; risolve all'apertura o rifiuta con il tipo di errore (es. "unavailable-id"). */
function openNode(factory: PeerFactory, id: string | undefined, timeoutMs: number): Promise<PeerNode> {
  return new Promise((resolve, reject) => {
    const node = factory(id);
    const timer = setTimeout(() => {
      node.destroy();
      reject(new Error('timeout'));
    }, timeoutMs);
    let opened = false;
    node.on('open', () => {
      opened = true;
      clearTimeout(timer);
      resolve(node);
    });
    node.on('error', (err) => {
      if (opened) return; // dopo l'apertura gli errori li gestisce chi usa il nodo
      clearTimeout(timer);
      node.destroy();
      reject(new Error(err?.type ?? 'network'));
    });
  });
}

export class PeerLink implements DuelLink {
  readonly isBot = false;
  index = 0;
  events: DuelLinkEvents = {};
  private node: PeerNode | null = null;
  private conn: PeerConn | null = null;
  private code = '';
  private closed = false;

  constructor(
    private readonly factory: PeerFactory,
    private readonly opts: { timeoutMs?: number; rand?: () => number } = {},
  ) {}

  private get timeoutMs(): number {
    return this.opts.timeoutMs ?? 8000;
  }

  /** Crea una stanza con un codice nuovo; ritenta se il codice è già preso. */
  async create(): Promise<void> {
    for (let attempt = 0; attempt < 5 && !this.closed; attempt++) {
      const code = makeRoomCode(this.opts.rand);
      try {
        await this.host(PEER_PREFIX + code, code);
        return;
      } catch (err) {
        if ((err as Error).message !== 'unavailable-id') return this.fail(err);
      }
    }
    this.fail(new Error('server-full'));
  }

  async join(code: string): Promise<void> {
    const clean = code.trim().toUpperCase().slice(0, 8);
    try {
      await this.guest(PEER_PREFIX + clean, clean);
    } catch (err) {
      this.fail(err);
    }
  }

  /** Partita rapida: entra nel primo posto occupato da qualcuno in attesa, altrimenti ne occupa uno. */
  async quick(): Promise<void> {
    this.events.onQueued?.();
    for (let slot = 0; slot < QUICK_SLOTS && !this.closed; slot++) {
      const id = `${PEER_PREFIX}quick-${slot}`;
      try {
        await this.guest(id, `Q${slot}`);
        return;
      } catch {
        // posto vuoto o già in partita: provo a occuparlo
      }
      try {
        await this.host(id, `Q${slot}`, true);
        return;
      } catch (err) {
        if ((err as Error).message !== 'unavailable-id') return this.fail(err);
      }
      // qualcuno l'ha occupato un attimo prima di me: provo a entrarci
      try {
        await this.guest(id, `Q${slot}`);
        return;
      } catch {
        // già in partita: passo al posto successivo
      }
    }
    this.fail(new Error('server-full'));
  }

  private async host(id: string, code: string, quick = false): Promise<void> {
    const node = await openNode(this.factory, id, this.timeoutMs);
    if (this.closed) return void node.destroy();
    this.node = node;
    this.code = code;
    this.index = 0;
    let roomed = false;
    node.on('connection', (c) => {
      if (this.conn || this.closed) {
        // stanza piena: rifiuto chi arriva dopo
        c.on('open', () => c.close());
        return;
      }
      this.attach(c);
      c.on('open', () => {
        // partita rapida: la stanza "nasce" quando arriva l'avversario (come col server)
        if (quick && !roomed) {
          roomed = true;
          this.events.onRoom?.(code, 0);
        }
        this.events.onPeerJoined?.();
      });
    });
    node.on('error', (err) => {
      if (err?.type === 'network' || err?.type === 'server-error') log.warn('net', 'broker P2P', err.type);
    });
    if (quick) this.events.onQueued?.();
    else this.events.onRoom?.(code, 0);
  }

  private async guest(id: string, code: string): Promise<void> {
    const node = await openNode(this.factory, undefined, this.timeoutMs);
    if (this.closed) return void node.destroy();
    await new Promise<void>((resolve, reject) => {
      const conn = node.connect(id);
      let settled = false;
      const done = (err?: Error): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          conn.close();
          node.destroy();
          reject(err);
        } else resolve();
      };
      const timer = setTimeout(() => done(new Error('room-not-found')), this.timeoutMs);
      node.on('error', (err) => done(new Error(err?.type === 'peer-unavailable' ? 'room-not-found' : (err?.type ?? 'network'))));
      conn.on('open', () => {
        clearTimeout(timer);
        // l'host chiude subito se la stanza è piena: aspetto un attimo prima di dichiararmi dentro
        setTimeout(() => {
          if (!conn.open) return done(new Error('room-full'));
          done();
          this.node = node;
          this.code = code;
          this.index = 1;
          this.attach(conn);
          this.events.onRoom?.(code, 1);
          this.events.onPeerJoined?.();
        }, 300);
      });
      conn.on('close', () => done(new Error('room-full')));
    });
  }

  private attach(c: PeerConn): void {
    this.conn = c;
    c.on('data', (raw) => this.onData(raw));
    c.on('close', () => {
      if (this.conn !== c) return;
      this.conn = null;
      if (this.closed) return;
      this.events.onPeerLeft?.();
      // come col server: l'host resta in attesa nella stessa stanza
      if (this.index === 0) this.events.onRoom?.(this.code, 0);
    });
    c.on('error', (err) => log.debug('net', 'connessione P2P', err));
  }

  private onData(raw: unknown): void {
    if (typeof raw !== 'string' || raw.length > 32_000) return;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const p = gamePayload.safeParse(json);
    if (p.success) this.events.onPayload?.(p.data);
    else log.debug('net', 'payload P2P scartato', p.error.issues);
  }

  private fail(err: unknown): void {
    if (this.closed) return;
    const code = err instanceof Error ? err.message : 'network';
    log.warn('net', 'duello P2P', code);
    this.events.onError?.(code);
  }

  send(p: GamePayload): void {
    if (this.conn?.open) this.conn.send(JSON.stringify(p));
  }

  close(): void {
    this.closed = true;
    this.conn?.close();
    this.conn = null;
    this.node?.destroy();
    this.node = null;
  }
}
