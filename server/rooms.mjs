// Logica delle stanze del duello, separata dal trasporto: si testa senza rete.
// Il server non conosce le regole del gioco: crea stanze da 2, fa matchmaking e inoltra i messaggi.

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

  leave(client) {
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
