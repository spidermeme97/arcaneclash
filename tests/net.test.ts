import { describe, expect, it } from 'vitest';
import { RoomServer } from '../server/rooms.mjs';
import { gamePayload } from '../src/net/protocol';

function client(id: string) {
  const inbox: Array<{ t: string; [k: string]: unknown }> = [];
  return { id, inbox, send: (m: unknown) => inbox.push(m as { t: string }) };
}

describe('server stanze', () => {
  it('crea, entra, inoltra, esce', () => {
    const s = new RoomServer({ rand: () => 0.1 });
    const a = client('a');
    const b = client('b');
    s.connect(a);
    s.connect(b);
    s.message(a, { t: 'create' });
    const created = a.inbox.find((m) => m.t === 'created');
    expect(created?.code).toMatch(/^[A-Z0-9]{4}$/);
    s.message(b, { t: 'join', code: created!.code });
    expect(b.inbox.find((m) => m.t === 'joined')?.index).toBe(1);
    expect(a.inbox.some((m) => m.t === 'peer-joined')).toBe(true);
    s.message(a, { t: 'relay', d: { k: 'rematch' } });
    expect(b.inbox.at(-1)).toEqual({ t: 'relay', d: { k: 'rematch' } });
    s.disconnect(b);
    expect(a.inbox.some((m) => m.t === 'peer-left')).toBe(true);
  });

  it('stanza piena, codice errato, messaggi malformati', () => {
    const s = new RoomServer();
    const [a, b, c] = [client('a'), client('b'), client('c')];
    s.message(a, { t: 'create' });
    const code = a.inbox.find((m) => m.t === 'created')!.code as string;
    s.message(b, { t: 'join', code });
    s.message(c, { t: 'join', code });
    expect(c.inbox.at(-1)).toEqual({ t: 'error', code: 'room-full' });
    s.message(c, { t: 'join', code: 'ZZZZ' });
    expect(c.inbox.at(-1)).toEqual({ t: 'error', code: 'room-not-found' });
    s.message(c, 'spazzatura');
    expect(c.inbox.at(-1)).toEqual({ t: 'error', code: 'bad-request' });
  });

  it('partita rapida abbina due giocatori in coda', () => {
    const s = new RoomServer();
    const [a, b] = [client('a'), client('b')];
    s.message(a, { t: 'quick' });
    expect(a.inbox.at(-1)?.t).toBe('queued');
    s.message(b, { t: 'quick' });
    expect(a.inbox.some((m) => m.t === 'created')).toBe(true);
    expect(b.inbox.some((m) => m.t === 'joined')).toBe(true);
  });
});

describe('protocollo', () => {
  it('accetta messaggi validi e scarta quelli malformati', () => {
    expect(gamePayload.safeParse({ k: 'ps', p: [0, 1, 2], yaw: 0, pitch: 0, ch: 0, w: false }).success).toBe(true);
    expect(gamePayload.safeParse({ k: 'hit', castId: 'x', dmg: 9999, kb: [0, 0, 0], slow: 0 }).success).toBe(false);
    expect(gamePayload.safeParse({ k: 'cast', m: { castId: 'x' } }).success).toBe(false);
    expect(gamePayload.safeParse({ k: 'eval', code: 'alert(1)' }).success).toBe(false);
  });
});

describe('protocollo: meccaniche nuove nel duello', () => {
  it('santuario, corpo a corpo e potenza del lancio passano; valori fuori limite no', () => {
    expect(gamePayload.safeParse({ k: 'dom', a: 'open', p: [1, 0, 2] }).success).toBe(true);
    expect(gamePayload.safeParse({ k: 'dom', a: 'nuke', p: [1, 0, 2] }).success).toBe(false);
    expect(gamePayload.safeParse({ k: 'mel', id: 'x', dmg: 14, kb: [0, 1, 0], crit: true }).success).toBe(true);
    expect(gamePayload.safeParse({ k: 'mel', id: 'x', dmg: 999, kb: [0, 1, 0], crit: false }).success).toBe(false);
    const cast = { castId: 'c', spellId: 'fireball', casterId: 'p0', charge: 1, origin: [0, 1, 0], dir: [0, 0, 1], point: null };
    expect(gamePayload.safeParse({ k: 'cast', m: { ...cast, pw: 1.7 } }).success).toBe(true);
    expect(gamePayload.safeParse({ k: 'cast', m: { ...cast, pw: 50 } }).success).toBe(false);
    expect(gamePayload.safeParse({ k: 'cast', m: cast }).success).toBe(true);
  });
});
