// Stanze "tutti contro tutti": più maghi nella stessa stanza, con un codice.
//
// Rete a stella: ogni ospite parla solo con l'host (posto 0), che inoltra i messaggi agli altri.
// Con N giocatori servono N-1 collegamenti invece di N·(N-1)/2: su telefoni e reti domestiche
// è molto più affidabile di una maglia "tutti con tutti".
//
//  · Collegamento diretto (GitHub Pages, nessun server): l'host registra "arcaneclash-p-<CODICE>"
//    sul broker pubblico di PeerJS e fa da smistatore (PartyHub).
//  · Server (se c'è): il server fa da smistatore, l'host resta comunque autorevole sulla partita.
//
// Tutto ciò che arriva dalla rete passa da partyFrame + gamePayload (Zod), come nel duello.
import { log } from '../kernel/log';
import { makeRoomCode } from './code';
import { duelServerUrl } from './link';
import { duelTransport } from './connect';
import { peerjsFactory, type PeerConn, type PeerFactory, type PeerNode } from './peer';
import { PartyHub } from './partyHub';
import { gamePayload, MAX_SEATS, partyFrame, partyServerMessage, type GamePayload, type PartyClientMessage, type PartyFrame } from './protocol';

export const PARTY_PREFIX = 'arcaneclash-p-';
/** Posti di una stanza nuova (tu + 5 amici). Il protocollo ne regge fino a MAX_SEATS. */
export const PARTY_SEATS = 6;
const MAX_RAW = 32_000;

export interface PartyEvents {
  /** sei nella stanza: il tuo posto (0 = host) e quanti posti ha */
  onRoom?(code: string, me: number, max: number): void;
  onMemberJoined?(seat: number): void;
  onMemberLeft?(seat: number): void;
  onPayload?(from: number, p: GamePayload): void;
  onError?(code: string): void;
  /** la stanza non c'è più (l'host è uscito o il collegamento è caduto) */
  onClose?(): void;
}

export interface PartyLink {
  /** il tuo posto; -1 finché non sei entrato */
  readonly me: number;
  readonly code: string;
  events: PartyEvents;
  /** posti occupati dagli ALTRI giocatori */
  members(): readonly number[];
  create(): Promise<void>;
  join(code: string): Promise<void>;
  /** a un posto, o a tutti gli altri se `to` manca */
  send(p: GamePayload, to?: number): void;
  close(): void;
}

export function parseJson(raw: unknown): unknown {
  if (typeof raw !== 'string' || raw.length > MAX_RAW) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

export function cleanCode(code: string): string {
  return code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

/** Stato comune a ogni client: applica le cornici in arrivo e le trasforma in eventi. */
abstract class PartyClient implements PartyLink {
  me = -1;
  code = '';
  events: PartyEvents = {};
  protected closed = false;
  private others = new Set<number>();

  members(): readonly number[] {
    return [...this.others].sort((a, b) => a - b);
  }

  abstract create(): Promise<void>;
  abstract join(code: string): Promise<void>;
  abstract send(p: GamePayload, to?: number): void;
  abstract close(): void;

  protected handleFrame(f: PartyFrame): void {
    if (this.closed) return;
    switch (f.c) {
      case 'welcome':
        this.me = f.you;
        this.code = f.code;
        this.others = new Set(f.peers.filter((i) => i !== f.you));
        this.events.onRoom?.(f.code, f.you, f.max);
        for (const i of this.members()) this.events.onMemberJoined?.(i);
        break;
      case 'join':
        if (f.i === this.me || this.others.has(f.i)) break;
        this.others.add(f.i);
        this.events.onMemberJoined?.(f.i);
        break;
      case 'left':
        if (!this.others.delete(f.i)) break;
        this.events.onMemberLeft?.(f.i);
        // senza host la partita non ha più un arbitro: la stanza è finita
        if (f.i === 0) this.lost();
        break;
      case 'full':
        this.fail('room-full');
        break;
      case 'msg': {
        if (f.f === undefined || !this.others.has(f.f)) break;
        const p = gamePayload.safeParse(f.d);
        if (p.success) this.events.onPayload?.(f.f, p.data);
        else log.debug('net', 'payload della stanza scartato', p.error.issues);
        break;
      }
    }
  }

  protected lost(): void {
    if (this.closed) return;
    this.closed = true;
    this.events.onClose?.();
    this.close();
  }

  protected fail(code: string): void {
    if (this.closed) return;
    log.warn('net', 'stanza', code);
    this.events.onError?.(code);
  }
}

// ───────── collegamento diretto (PeerJS) ─────────

function openNode(factory: PeerFactory, id: string | undefined, timeoutMs: number): Promise<PeerNode> {
  return new Promise((resolve, reject) => {
    const node = factory(id);
    let opened = false;
    const timer = setTimeout(() => {
      node.destroy();
      reject(new Error('timeout'));
    }, timeoutMs);
    node.on('open', () => {
      opened = true;
      clearTimeout(timer);
      resolve(node);
    });
    node.on('error', (err) => {
      if (opened) return;
      clearTimeout(timer);
      node.destroy();
      reject(new Error(err?.type ?? 'network'));
    });
  });
}

export class PeerPartyLink extends PartyClient {
  private node: PeerNode | null = null;
  private upstream: PeerConn | null = null;
  private hub: PartyHub | null = null;
  private conns = new Set<PeerConn>();

  constructor(
    private readonly factory: PeerFactory,
    private readonly opts: { timeoutMs?: number; rand?: () => number; seats?: number } = {},
  ) {
    super();
  }

  private get timeoutMs(): number {
    return this.opts.timeoutMs ?? 8000;
  }

  async create(): Promise<void> {
    const seats = Math.max(2, Math.min(MAX_SEATS, this.opts.seats ?? PARTY_SEATS));
    for (let attempt = 0; attempt < 5 && !this.closed; attempt++) {
      const code = makeRoomCode(this.opts.rand);
      let node: PeerNode;
      try {
        node = await openNode(this.factory, PARTY_PREFIX + code, this.timeoutMs);
      } catch (err) {
        if ((err as Error).message === 'unavailable-id') continue;
        return this.fail((err as Error).message);
      }
      if (this.closed) return void node.destroy();
      this.node = node;
      const hub = new PartyHub(code, seats, { deliver: (f) => this.handleFrame(f) });
      this.hub = hub;
      node.on('connection', (c) => this.accept(hub, c));
      node.on('error', (err) => {
        if (err?.type === 'network' || err?.type === 'server-error') log.warn('net', 'broker P2P', err.type);
      });
      this.handleFrame({ c: 'welcome', code, you: 0, peers: [], max: seats });
      return;
    }
    this.fail('server-full');
  }

  /** Solo host: un ospite bussa. */
  private accept(hub: PartyHub, c: PeerConn): void {
    let seat: number | null = null;
    c.on('open', () => {
      if (this.closed) return c.close();
      this.conns.add(c);
      seat = hub.add({ deliver: (f) => c.open && c.send(JSON.stringify(f)) });
      // stanza piena: gli lascio il tempo di leggere il "full" e chiudo
      if (seat === null) setTimeout(() => c.close(), 300);
    });
    c.on('data', (raw) => {
      if (seat === null) return;
      const f = partyFrame.safeParse(parseJson(raw));
      if (!f.success || f.data.c !== 'msg') return;
      // l'host inoltra solo messaggi di gioco validi, col mittente vero (non quello dichiarato)
      const p = gamePayload.safeParse(f.data.d);
      if (p.success) hub.route(seat, f.data.to, p.data);
    });
    c.on('close', () => {
      this.conns.delete(c);
      if (seat !== null) hub.remove(seat);
      seat = null;
    });
    c.on('error', (err) => log.debug('net', 'connessione P2P', err));
  }

  async join(code: string): Promise<void> {
    const clean = cleanCode(code);
    let node: PeerNode;
    try {
      node = await openNode(this.factory, undefined, this.timeoutMs);
    } catch (err) {
      return this.fail((err as Error).message);
    }
    if (this.closed) return void node.destroy();
    this.node = node;
    await new Promise<void>((resolve) => {
      const conn = node.connect(PARTY_PREFIX + clean);
      let settled = false;
      const settle = (err?: string): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) {
          conn.close();
          this.fail(err);
        }
        resolve();
      };
      const timer = setTimeout(() => settle('room-not-found'), this.timeoutMs);
      node.on('error', (err) => settle(err?.type === 'peer-unavailable' ? 'room-not-found' : (err?.type ?? 'network')));
      conn.on('data', (raw) => {
        const f = partyFrame.safeParse(parseJson(raw));
        if (!f.success) return;
        if (!settled) {
          if (f.data.c === 'full') return settle('room-full');
          if (f.data.c !== 'welcome') return;
          this.upstream = conn;
          settle();
        }
        this.handleFrame(f.data);
      });
      conn.on('close', () => {
        if (!settled) return settle('room-not-found');
        if (this.upstream === conn) this.lost();
      });
      conn.on('error', (err) => log.debug('net', 'connessione P2P', err));
    });
  }

  send(p: GamePayload, to?: number): void {
    if (this.closed) return;
    if (this.hub) this.hub.route(0, to, p);
    else if (this.upstream?.open) this.upstream.send(JSON.stringify(to === undefined ? { c: 'msg', d: p } : { c: 'msg', to, d: p }));
  }

  close(): void {
    this.closed = true;
    for (const c of this.conns) c.close();
    this.conns.clear();
    this.upstream?.close();
    this.upstream = null;
    this.hub = null;
    this.node?.destroy();
    this.node = null;
  }
}

// ───────── server (WebSocket) ─────────

export class WsPartyLink extends PartyClient {
  private ws: WebSocket | null = null;

  constructor(private readonly seats = PARTY_SEATS) {
    super();
  }

  static connect(url: string, timeoutMs = 4000, seats = PARTY_SEATS): Promise<WsPartyLink> {
    return new Promise((resolve, reject) => {
      const link = new WsPartyLink(seats);
      const ws = new WebSocket(url);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('timeout'));
      }, timeoutMs);
      ws.onopen = () => {
        clearTimeout(timer);
        link.ws = ws;
        resolve(link);
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('connessione fallita'));
      };
      ws.onmessage = (ev) => link.onMessage(ev.data);
      ws.onclose = () => link.lost();
    });
  }

  /** visibile per i test */
  onMessage(raw: unknown): void {
    const m = partyServerMessage.safeParse(parseJson(raw));
    if (!m.success) return;
    if (m.data.t === 'error') return this.fail(m.data.code);
    if (m.data.t !== 'party') return;
    const f = partyFrame.safeParse(m.data.m);
    if (f.success) this.handleFrame(f.data);
  }

  private raw(m: PartyClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  create(): Promise<void> {
    this.raw({ t: 'party-create', max: this.seats });
    return Promise.resolve();
  }

  join(code: string): Promise<void> {
    this.raw({ t: 'party-join', code: cleanCode(code) });
    return Promise.resolve();
  }

  send(p: GamePayload, to?: number): void {
    this.raw(to === undefined ? { t: 'party-send', d: p } : { t: 'party-send', to, d: p });
  }

  close(): void {
    this.closed = true;
    this.raw({ t: 'leave' });
    this.ws?.close();
    this.ws = null;
  }
}

/** Server se raggiungibile, altrimenti collegamento diretto (come il duello). */
export async function connectParty(
  deps: { transport?: 'auto' | 'p2p'; server?: () => Promise<PartyLink>; p2p?: () => Promise<PartyLink> } = {},
): Promise<PartyLink> {
  const transport = deps.transport ?? duelTransport();
  const p2p = deps.p2p ?? (async () => new PeerPartyLink(await peerjsFactory()));
  if (transport === 'p2p') return p2p();
  // un po' più del duello: con più telefoni in stanza meglio non finire per sbaglio sul collegamento diretto
  const server = deps.server ?? (() => WsPartyLink.connect(duelServerUrl(), 5000));
  try {
    return await server();
  } catch (err) {
    log.info('party', 'server assente, uso il collegamento diretto', err);
    return p2p();
  }
}
