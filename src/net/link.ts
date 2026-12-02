// Collegamento del duello. Il gioco parla con un DuelLink; che dietro ci sia un server WebSocket
// (due browser) o un bot locale non gli interessa. Per WebRTC P2P basterà un'altra implementazione.
import { log } from '../kernel/log';
import { gamePayload, serverMessage, type ClientMessage, type GamePayload } from './protocol';

export interface DuelLinkEvents {
  onRoom?(code: string, index: number): void;
  onQueued?(): void;
  onPeerJoined?(): void;
  onPeerLeft?(): void;
  onPayload?(p: GamePayload): void;
  onError?(code: string): void;
  onClose?(): void;
}

export interface DuelLink {
  readonly isBot: boolean;
  /** 0 = host (autorevole su round e punti), 1 = ospite */
  index: number;
  events: DuelLinkEvents;
  send(p: GamePayload): void;
  close(): void;
  /** solo per il bot: avanzamento della simulazione */
  update?(dt: number): void;
}

export function duelServerUrl(): string {
  // build statica (es. GitHub Pages): il duello passa dal server indicato in VITE_DUEL_SERVER (es. wss://arcaneclash.onrender.com/ws)
  const remote = import.meta.env?.VITE_DUEL_SERVER as string | undefined;
  if (remote) return remote;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

export class WebSocketLink implements DuelLink {
  readonly isBot = false;
  index = 0;
  events: DuelLinkEvents = {};
  private ws: WebSocket | null = null;
  private closedByUs = false;

  static connect(url: string, timeoutMs = 4000): Promise<WebSocketLink> {
    return new Promise((resolve, reject) => {
      const link = new WebSocketLink();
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
      ws.onclose = () => {
        if (!link.closedByUs) link.events.onClose?.();
      };
    });
  }

  private onMessage(raw: unknown): void {
    if (typeof raw !== 'string' || raw.length > 32_000) return;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return;
    }
    const msg = serverMessage.safeParse(json);
    if (!msg.success) return;
    const m = msg.data;
    switch (m.t) {
      case 'created':
        this.index = 0;
        this.events.onRoom?.(m.code, 0);
        break;
      case 'joined':
        this.index = m.index;
        this.events.onRoom?.(m.code, m.index);
        break;
      case 'queued':
        this.events.onQueued?.();
        break;
      case 'peer-joined':
        this.events.onPeerJoined?.();
        break;
      case 'peer-left':
        this.events.onPeerLeft?.();
        break;
      case 'error':
        this.events.onError?.(m.code);
        break;
      case 'relay': {
        const p = gamePayload.safeParse(m.d);
        if (p.success) this.events.onPayload?.(p.data);
        else log.debug('net', 'payload scartato', p.error.issues);
        break;
      }
    }
  }

  private raw(m: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  create(): void {
    this.raw({ t: 'create' });
  }

  join(code: string): void {
    this.raw({ t: 'join', code });
  }

  quick(): void {
    this.raw({ t: 'quick' });
  }

  send(p: GamePayload): void {
    this.raw({ t: 'relay', d: p });
  }

  close(): void {
    this.closedByUs = true;
    this.raw({ t: 'leave' });
    this.ws?.close();
    this.ws = null;
  }
}
