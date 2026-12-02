// Smistamento di una stanza "tutti contro tutti" a stella: l'host tiene i posti e inoltra i messaggi.
// Logica pura (niente rete): la usa l'host del collegamento diretto; il server fa lo stesso in rooms.mjs.
import type { PartyFrame } from './protocol';

export interface HubMember {
  deliver(frame: PartyFrame): void;
}

export class PartyHub {
  private readonly seats: Array<HubMember | null>;

  /** Il posto 0 è dell'host (chi ha creato la stanza). */
  constructor(readonly code: string, readonly max: number, host: HubMember) {
    this.seats = Array.from({ length: max }, () => null);
    this.seats[0] = host;
  }

  /** Posti occupati, in ordine. */
  occupied(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.seats.length; i++) if (this.seats[i]) out.push(i);
    return out;
  }

  get size(): number {
    return this.occupied().length;
  }

  /** Fa entrare un membro nel primo posto libero; null se la stanza è piena (e glielo dice). */
  add(m: HubMember): number | null {
    const seat = this.seats.indexOf(null);
    if (seat < 0) {
      m.deliver({ c: 'full' });
      return null;
    }
    const peers = this.occupied();
    this.seats[seat] = m;
    m.deliver({ c: 'welcome', code: this.code, you: seat, peers, max: this.max });
    for (const i of peers) this.seats[i]!.deliver({ c: 'join', i: seat });
    return seat;
  }

  /** Libera un posto e avvisa gli altri. */
  remove(seat: number): void {
    if (seat <= 0 || !this.seats[seat]) return;
    this.seats[seat] = null;
    for (const i of this.occupied()) this.seats[i]!.deliver({ c: 'left', i: seat });
  }

  /** Inoltra un messaggio (già validato) da `from` a `to`, o a tutti gli altri se `to` manca. */
  route(from: number, to: number | undefined, d: unknown): void {
    if (!this.seats[from]) return;
    if (to !== undefined) {
      if (to !== from) this.seats[to]?.deliver({ c: 'msg', f: from, to, d });
      return;
    }
    for (let i = 0; i < this.seats.length; i++) if (i !== from) this.seats[i]?.deliver({ c: 'msg', f: from, d });
  }
}
