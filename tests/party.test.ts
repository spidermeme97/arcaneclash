import { describe, expect, it } from 'vitest';
import { RoomServer } from '../server/rooms.mjs';
import { PartyHub } from '../src/net/partyHub';
import { PARTY_PREFIX, PeerPartyLink, WsPartyLink, connectParty, type PartyLink } from '../src/net/party';
import { gamePayload, partyFrame, type GamePayload, type PartyFrame } from '../src/net/protocol';
import { broker } from './helpers/fakePeer';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function member() {
  const inbox: PartyFrame[] = [];
  return { inbox, deliver: (f: PartyFrame) => inbox.push(f) };
}

function record(link: PartyLink) {
  const log: string[] = [];
  const data: Array<[number, GamePayload]> = [];
  link.events = {
    onRoom: (code, me, max) => log.push(`room:${code}:${me}:${max}`),
    onMemberJoined: (i) => log.push(`join:${i}`),
    onMemberLeft: (i) => log.push(`left:${i}`),
    onError: (c) => log.push(`error:${c}`),
    onClose: () => log.push('close'),
    onPayload: (from, p) => data.push([from, p]),
  };
  return { log, data };
}

describe('smistamento della stanza (PartyHub)', () => {
  it('assegna i posti, avvisa gli altri e libera il posto di chi esce', () => {
    const host = member();
    const hub = new PartyHub('ABCD', 3, host);
    const a = member();
    const b = member();
    expect(hub.add(a)).toBe(1);
    expect(a.inbox[0]).toEqual({ c: 'welcome', code: 'ABCD', you: 1, peers: [0], max: 3 });
    expect(host.inbox).toEqual([{ c: 'join', i: 1 }]);
    expect(hub.add(b)).toBe(2);
    expect(b.inbox[0]).toMatchObject({ you: 2, peers: [0, 1] });
    expect(a.inbox.at(-1)).toEqual({ c: 'join', i: 2 });
    // stanza piena
    const c = member();
    expect(hub.add(c)).toBeNull();
    expect(c.inbox).toEqual([{ c: 'full' }]);
    hub.remove(1);
    expect(host.inbox.at(-1)).toEqual({ c: 'left', i: 1 });
    expect(b.inbox.at(-1)).toEqual({ c: 'left', i: 1 });
    // il posto libero si riusa
    expect(hub.add(c)).toBe(1);
    expect(hub.occupied()).toEqual([0, 1, 2]);
    // l'host non si può togliere da qui
    hub.remove(0);
    expect(hub.size).toBe(3);
  });

  it('inoltra a tutti gli altri o a uno solo, col mittente vero', () => {
    const host = member();
    const hub = new PartyHub('ABCD', 4, host);
    const a = member();
    const b = member();
    hub.add(a);
    hub.add(b);
    host.inbox.length = a.inbox.length = b.inbox.length = 0;
    hub.route(1, undefined, { k: 'rematch' });
    expect(a.inbox).toEqual([]);
    expect(host.inbox).toEqual([{ c: 'msg', f: 1, d: { k: 'rematch' } }]);
    expect(b.inbox).toEqual([{ c: 'msg', f: 1, d: { k: 'rematch' } }]);
    hub.route(2, 1, { k: 'rel', id: 'x' });
    expect(a.inbox).toEqual([{ c: 'msg', f: 2, to: 1, d: { k: 'rel', id: 'x' } }]);
    expect(host.inbox).toHaveLength(1);
    // da un posto vuoto o verso sé stessi: niente
    hub.route(3, undefined, { k: 'rematch' });
    hub.route(1, 1, { k: 'rematch' });
    expect(a.inbox).toHaveLength(1);
  });
});

describe('stanza tutti contro tutti, collegamento diretto', () => {
  it('quattro maghi: entrano, si parlano col mittente giusto, escono', async () => {
    const f = broker();
    const host = new PeerPartyLink(f, { rand: () => 0.2, timeoutMs: 500, seats: 4 });
    const h = record(host);
    await host.create();
    expect(host.me).toBe(0);
    const code = host.code;
    expect(h.log).toEqual([`room:${code}:0:4`]);

    const guests = [0, 1, 2].map(() => new PeerPartyLink(f, { timeoutMs: 500 }));
    const recs = guests.map(record);
    for (const g of guests) await g.join(code.toLowerCase());
    await wait(10);
    expect(guests.map((g) => g.me)).toEqual([1, 2, 3]);
    expect(host.members()).toEqual([1, 2, 3]);
    expect(guests[2]!.members()).toEqual([0, 1, 2]);
    expect(recs[0]!.log).toEqual([`room:${code}:1:4`, 'join:0', 'join:2', 'join:3']);

    // a tutti
    guests[0]!.send({ k: 'rel', id: 'a' });
    // a uno solo (l'host)
    guests[1]!.send({ k: 'rematch' }, 0);
    // dall'host a uno solo
    host.send({ k: 'rel', id: 'h' }, 3);
    await wait(10);
    expect(h.data).toEqual([
      [1, { k: 'rel', id: 'a' }],
      [2, { k: 'rematch' }],
    ]);
    expect(recs[1]!.data).toEqual([[1, { k: 'rel', id: 'a' }]]);
    // ordine libero: il messaggio dell'ospite fa due salti, quello dell'host uno
    expect(recs[2]!.data).toHaveLength(2);
    expect(recs[2]!.data).toEqual(expect.arrayContaining([
      [1, { k: 'rel', id: 'a' }],
      [0, { k: 'rel', id: 'h' }],
    ]));
    expect(recs[0]!.data).toEqual([]);

    guests[1]!.close();
    await wait(10);
    expect(h.log.at(-1)).toBe('left:2');
    expect(recs[0]!.log.at(-1)).toBe('left:2');
    expect(host.members()).toEqual([1, 3]);

    // l'host esce: per gli altri la stanza è finita
    host.close();
    await wait(10);
    expect(recs[0]!.log).toContain('close');
    expect(recs[2]!.log).toContain('close');
  });

  it('stanza piena e stanza inesistente', async () => {
    const f = broker();
    const host = new PeerPartyLink(f, { timeoutMs: 500, seats: 2 });
    await host.create();
    const a = new PeerPartyLink(f, { timeoutMs: 500 });
    await a.join(host.code);
    const late = new PeerPartyLink(f, { timeoutMs: 500 });
    const l = record(late);
    await late.join(host.code);
    expect(l.log).toEqual(['error:room-full']);
    const lost = new PeerPartyLink(f, { timeoutMs: 200 });
    const lo = record(lost);
    await lost.join('ZZZZ');
    expect(lo.log).toEqual(['error:room-not-found']);
    host.close();
  });

  it("l'host scarta messaggi malformati e non si fida del mittente dichiarato", async () => {
    const f = broker();
    const host = new PeerPartyLink(f, { timeoutMs: 500 });
    const h = record(host);
    await host.create();
    const honest = new PeerPartyLink(f, { timeoutMs: 500 });
    const hr = record(honest);
    await honest.join(host.code);
    const intruder = f();
    await wait(1);
    const c = intruder.connect(PARTY_PREFIX + host.code);
    await wait(10);
    c.send('non json');
    c.send(JSON.stringify({ c: 'msg', d: { k: 'hit', dmg: 9999 } }));
    c.send(JSON.stringify({ c: 'welcome', code: 'X', you: 0, peers: [], max: 2 }));
    // finge di essere l'host: il mittente lo scrive chi inoltra
    c.send(JSON.stringify({ c: 'msg', f: 0, d: { k: 'rematch' } }));
    await wait(10);
    expect(h.data).toEqual([[2, { k: 'rematch' }]]);
    expect(hr.data).toEqual([[2, { k: 'rematch' }]]);
    host.close();
  });
});

describe('stanza tutti contro tutti, server', () => {
  function client(id: string) {
    const inbox: Array<{ t: string; m?: PartyFrame; code?: string }> = [];
    return { id, inbox, send: (m: unknown) => inbox.push(m as { t: string }), frames: () => inbox.filter((m) => m.t === 'party').map((m) => partyFrame.parse(m.m)) };
  }

  it('crea, entra fino al limite, smista e chiude se esce l’host', () => {
    const s = new RoomServer({ rand: () => 0.3 });
    const [h, a, b, c] = ['h', 'a', 'b', 'c'].map(client);
    for (const x of [h, a, b, c]) s.connect(x!);
    s.message(h!, { t: 'party-create', max: 3 });
    const welcome = h!.frames()[0]!;
    expect(welcome).toMatchObject({ c: 'welcome', you: 0, peers: [], max: 3 });
    const code = (welcome as { code: string }).code;
    s.message(a!, { t: 'party-join', code: code.toLowerCase() });
    s.message(b!, { t: 'party-join', code });
    s.message(c!, { t: 'party-join', code });
    expect(a!.frames()[0]).toMatchObject({ you: 1, peers: [0] });
    expect(b!.frames()[0]).toMatchObject({ you: 2, peers: [0, 1] });
    expect(c!.frames()).toEqual([{ c: 'full' }]);
    expect(h!.frames().slice(1)).toEqual([{ c: 'join', i: 1 }, { c: 'join', i: 2 }]);

    s.message(b!, { t: 'party-send', d: { k: 'rematch' } });
    expect(h!.frames().at(-1)).toEqual({ c: 'msg', f: 2, d: { k: 'rematch' } });
    expect(a!.frames().at(-1)).toEqual({ c: 'msg', f: 2, d: { k: 'rematch' } });
    s.message(a!, { t: 'party-send', to: 2, d: { k: 'rel', id: 'x' } });
    expect(b!.frames().at(-1)).toEqual({ c: 'msg', f: 1, to: 2, d: { k: 'rel', id: 'x' } });
    expect(h!.frames().at(-1)).toEqual({ c: 'msg', f: 2, d: { k: 'rematch' } });

    s.message(c!, { t: 'party-join', code: 'ZZZZ' });
    expect(c!.inbox.at(-1)).toEqual({ t: 'error', code: 'room-not-found' });

    s.disconnect(a!);
    expect(b!.frames().at(-1)).toEqual({ c: 'left', i: 1 });
    s.disconnect(h!);
    expect(b!.frames().at(-1)).toEqual({ c: 'left', i: 0 });
    expect(s.parties.size).toBe(0);
  });

  it('il client WebSocket trasforma le cornici del server in eventi', () => {
    const link = new WsPartyLink();
    const r = record(link);
    link.onMessage(JSON.stringify({ t: 'party', m: { c: 'welcome', code: 'ABCD', you: 2, peers: [0, 1], max: 6 } }));
    link.onMessage(JSON.stringify({ t: 'party', m: { c: 'msg', f: 1, d: { k: 'rematch' } } }));
    link.onMessage(JSON.stringify({ t: 'party', m: { c: 'msg', f: 5, d: { k: 'rematch' } } })); // posto vuoto
    link.onMessage(JSON.stringify({ t: 'party', m: { c: 'msg', f: 1, d: { k: 'hit', dmg: 1e6 } } })); // malformato
    link.onMessage('spazzatura');
    link.onMessage(JSON.stringify({ t: 'error', code: 'room-not-found' }));
    expect(r.log).toEqual(['room:ABCD:2:6', 'join:0', 'join:1', 'error:room-not-found']);
    expect(r.data).toEqual([[1, { k: 'rematch' }]]);
    link.onMessage(JSON.stringify({ t: 'party', m: { c: 'left', i: 0 } }));
    expect(r.log.slice(-2)).toEqual(['left:0', 'close']);
  });

  it('senza server usa il collegamento diretto', async () => {
    const p2p = new PeerPartyLink(broker());
    const link = await connectParty({ transport: 'auto', server: () => Promise.reject(new Error('giù')), p2p: async () => p2p });
    expect(link).toBe(p2p);
  });
});

describe('protocollo tutti contro tutti', () => {
  it('stato della partita e colpo corpo a corpo con destinatario', () => {
    const fm = { k: 'fm', phase: 'fight', round: 2, hp: [100, null, 40], alive: [true, false, true], score: [1, 0, 0], t: 3, winner: -1 };
    expect(gamePayload.safeParse(fm).success).toBe(true);
    expect(gamePayload.safeParse({ ...fm, hp: Array(9).fill(1) }).success).toBe(false);
    expect(gamePayload.safeParse({ ...fm, winner: 8 }).success).toBe(false);
    expect(gamePayload.safeParse({ k: 'mel', id: 'x', dmg: 10, kb: [0, 0, 0], crit: false, to: 3 }).success).toBe(true);
    expect(gamePayload.safeParse({ k: 'mel', id: 'x', dmg: 10, kb: [0, 0, 0], crit: false, to: 99 }).success).toBe(false);
  });
});
