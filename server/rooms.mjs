// Logica delle stanze del duello, separata dal trasporto: si testa senza rete.
// Il server non conosce le regole del gioco: crea stanze da 2, fa matchmaking e inoltra i messaggi.
// Stanze "tutti contro tutti" (party-*): fino a MAX_SEATS posti, il posto 0 è l'host; il server
// smista i messaggi col mittente vero (src/net/partyHub.ts fa lo stesso sul collegamento diretto).

export const MAX_SEATS = 8;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // niente 0/O, 1/I

export function makeCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < 4; i++) s += ALPHABET[Math.floor(rand() * ALPHABET.length)];
  return s;
}

export class RoomServer {
  constructor({ rand = Math.random, maxRooms = 2000 } = {}) {
    this.rand = rand;
    this.maxRooms = maxRooms;
    /** @type {Map<string, {code: string, players: any[], quick: boolean}>} */
    this.rooms = new Map();
    /** @type {any[]} */
    this.queue = [];
    /** @type {Map<string, {code: string, max: number, seats: any[]}>} */
    this.parties = new Map();
  }

  /** client: { id, send(obj), room?: string } */
  connect(client) {
    client.room = null;
    client.send({ t: 'hello', v: 1 });
  }

  message(client, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return client.send({ t: 'error', code: 'bad-request' });
    switch (msg.t) {
      case 'create':
        return this.create(client, false);
      case 'join':
        return this.join(client, String(msg.code ?? '').toUpperCase().slice(0, 8));
      case 'quick':
        return this.quick(client);
      case 'relay':
        return this.relay(client, msg.d);
      case 'leave':
        return this.leave(client);
      case 'party-create':
        return this.partyCreate(client, Number(msg.max));
      case 'party-join':
        return this.partyJoin(client, String(msg.code ?? '').toUpperCase().slice(0, 8));
      case 'party-send':
        return this.partySend(client, msg.to, msg.d);
      default:
        return client.send({ t: 'error', code: 'bad-request' });
    }
  }

  create(client, quick) {
    this.leave(client);
    if (this.rooms.size >= this.maxRooms) return client.send({ t: 'error', code: 'server-full' });
    let code;
    do code = makeCode(this.rand);
    while (this.rooms.has(code));
    const room = { code, players: [client], quick };
    this.rooms.set(code, room);
    client.room = code;
    client.send({ t: 'created', code });
    return room;
  }

  join(client, code) {
    const room = this.rooms.get(code);
    if (!room) return client.send({ t: 'error', code: 'room-not-found' });
    if (room.players.length >= 2) return client.send({ t: 'error', code: 'room-full' });
    if (room.players.includes(client)) return;
    this.leave(client);
    room.players.push(client);
    client.room = code;
    client.send({ t: 'joined', code, index: 1 });
    for (const p of room.players) p.send({ t: 'peer-joined' });
  }

  quick(client) {
    this.leave(client);
    const waiting = this.queue.shift();
    if (waiting && waiting !== client) {
      const room = this.create(waiting, true);
      if (room) this.join(client, room.code);
    } else {
      this.queue.push(client);
      client.send({ t: 'queued' });
    }
  }

  relay(client, d) {
    const room = client.room && this.rooms.get(client.room);
    if (!room) return;
    for (const p of room.players) if (p !== client) p.send({ t: 'relay', d });
  }

  // ───────── tutti contro tutti ─────────
  partyCreate(client, max) {
    this.leave(client);
    if (this.rooms.size + this.parties.size >= this.maxRooms) return client.send({ t: 'error', code: 'server-full' });
    const seats = Number.isInteger(max) ? Math.max(2, Math.min(MAX_SEATS, max)) : 6;
    let code;
    do code = makeCode(this.rand);
    while (this.rooms.has(code) || this.parties.has(code));
    const party = { code, max: seats, seats: Array.from({ length: seats }, () => null) };
    party.seats[0] = client;
    this.parties.set(code, party);
    client.party = code;
    client.seat = 0;
    client.send({ t: 'party', m: { c: 'welcome', code, you: 0, peers: [], max: seats } });
  }

  partyJoin(client, code) {
    const party = this.parties.get(code);
    if (!party) return client.send({ t: 'error', code: 'room-not-found' });
    if (party.seats.includes(client)) return;
    const seat = party.seats.indexOf(null);
    if (seat < 0) return client.send({ t: 'party', m: { c: 'full' } });
    this.leave(client);
    const peers = party.seats.flatMap((c, i) => (c ? [i] : []));
    party.seats[seat] = client;
    client.party = code;
    client.seat = seat;
    client.send({ t: 'party', m: { c: 'welcome', code, you: seat, peers, max: party.max } });
    for (const i of peers) party.seats[i].send({ t: 'party', m: { c: 'join', i: seat } });
  }

  partySend(client, to, d) {
    const party = client.party && this.parties.get(client.party);
    if (!party || party.seats[client.seat] !== client) return;
    const from = client.seat;
    if (to !== undefined) {
      if (!Number.isInteger(to) || to === from) return;
      party.seats[to]?.send({ t: 'party', m: { c: 'msg', f: from, to, d } });
      return;
    }
    party.seats.forEach((c, i) => {
      if (c && i !== from) c.send({ t: 'party', m: { c: 'msg', f: from, d } });
    });
  }

  partyLeave(client) {
    const party = client.party && this.parties.get(client.party);
    const seat = client.seat;
    client.party = null;
    client.seat = -1;
    if (!party || party.seats[seat] !== client) return;
    party.seats[seat] = null;
    for (const c of party.seats) if (c) c.send({ t: 'party', m: { c: 'left', i: seat } });
    // senza host la partita non ha arbitro: la stanza si chiude (i client lo sanno dal "left" del posto 0)
    if (seat === 0 || party.seats.every((c) => !c)) {
      for (const c of party.seats) if (c) (c.party = null), (c.seat = -1);
      this.parties.delete(party.code);
    }
  }

  leave(client) {
    this.partyLeave(client);
    this.queue = this.queue.filter((c) => c !== client);
    const room = client.room && this.rooms.get(client.room);
    client.room = null;
    if (!room) return;
    room.players = room.players.filter((p) => p !== client);
    for (const p of room.players) p.send({ t: 'peer-left' });
    if (room.players.length === 0) this.rooms.delete(room.code);
    else if (room.players.length === 1) {
      // chi resta diventa host di una stanza "nuova" con lo stesso codice
      room.players[0].send({ t: 'created', code: room.code });
    }
  }

  disconnect(client) {
    this.leave(client);
  }
}
