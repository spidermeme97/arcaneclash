// Sceglie il trasporto del duello: il server (WebSocket su /ws, es. su Render) se c'è,
// altrimenti il collegamento diretto tra browser (WebRTC) — es. su GitHub Pages.
import { log } from '../kernel/log';
import { WebSocketLink, duelServerUrl, type DuelLink } from './link';
import { PeerLink, peerjsFactory } from './peer';

export interface RoomLink extends DuelLink {
  create(): void | Promise<void>;
  join(code: string): void | Promise<void>;
  quick(): void | Promise<void>;
}

/** "p2p" forza il collegamento diretto (build statiche senza server). */
export function duelTransport(): 'auto' | 'p2p' {
  return (import.meta.env?.VITE_DUEL_TRANSPORT as string | undefined) === 'p2p' ? 'p2p' : 'auto';
}

export async function connectDuel(
  deps: {
    transport?: 'auto' | 'p2p';
    server?: () => Promise<RoomLink>;
    p2p?: () => Promise<RoomLink>;
  } = {},
): Promise<RoomLink> {
  const transport = deps.transport ?? duelTransport();
  const p2p = deps.p2p ?? (async () => new PeerLink(await peerjsFactory()));
  if (transport === 'p2p') return p2p();
  const server = deps.server ?? (() => WebSocketLink.connect(duelServerUrl(), 3000));
  try {
    return await server();
  } catch (err) {
    log.info('duel', 'server del duello assente, uso il collegamento diretto', err);
    return p2p();
  }
}
