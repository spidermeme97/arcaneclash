// Protocollo di rete del duello. Tutto ciò che arriva dalla rete passa da questi schemi:
// un messaggio malformato viene scartato, mai eseguito.
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;

const v3 = z.tuple([z.number(), z.number(), z.number()]);

/** posti massimi di una stanza "tutti contro tutti" (limite del protocollo; la stanza può averne meno) */
export const MAX_SEATS = 8;
const seat = z.number().int().min(0).max(MAX_SEATS - 1);

// ───────── server → client ─────────
export const serverMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), v: z.number() }),
  z.object({ t: z.literal('created'), code: z.string() }),
  z.object({ t: z.literal('joined'), code: z.string(), index: z.number().int().min(0).max(1) }),
  z.object({ t: z.literal('queued') }),
  z.object({ t: z.literal('peer-joined') }),
  z.object({ t: z.literal('peer-left') }),
  z.object({ t: z.literal('relay'), d: z.unknown() }),
  z.object({ t: z.literal('error'), code: z.string() }),
]);
export type ServerMessage = z.infer<typeof serverMessage>;

export type ClientMessage =
  | { t: 'create' }
  | { t: 'join'; code: string }
  | { t: 'quick' }
  | { t: 'relay'; d: GamePayload }
  | { t: 'leave' };

// ───────── client ↔ client (inoltrati dal server) ─────────
export const castPayload = z.object({
  castId: z.string().max(64),
  spellId: z.string().max(40),
  casterId: z.string().max(16),
  charge: z.number().min(0).max(1),
  origin: v3,
  dir: v3,
  point: v3.nullable(),
  /** potenza del lancio (Intonazione, Scintilla, classe): facoltativa, compatibile con i client vecchi */
  pw: z.number().min(0.25).max(4.5).optional(),
});

export const gamePayload = z.discriminatedUnion('k', [
  z.object({ k: z.literal('hello'), name: z.string().max(16), version: z.number() }),
  // sd: direzione dello scudo, se alzato; sw: scudo largo a due mani (facoltativi: compatibili con i client vecchi)
  // mn: mana 0..1; au: aure attive [id, tipo, stack, secondi rimasti] (facoltativi: solo per il HUD dell'avversario)
  z.object({
    k: z.literal('ps'), p: v3, yaw: z.number(), pitch: z.number(), ch: z.number(), w: z.boolean(), sd: v3.optional(), sw: z.boolean().optional(),
    mn: z.number().min(0).max(1).optional(),
    au: z.array(z.tuple([z.string().max(24), z.string().max(12), z.number().int().min(0).max(10), z.number().min(0).max(60)])).max(8).optional(),
  }),
  z.object({ k: z.literal('cast'), m: castPayload }),
  z.object({ k: z.literal('rel'), id: z.string().max(64) }),
  z.object({ k: z.literal('hit'), castId: z.string().max(64), dmg: z.number().min(0).max(200), kb: v3, slow: z.number().min(0).max(10) }),
  z.object({
    k: z.literal('match'),
    phase: z.enum(['waiting', 'countdown', 'fight', 'roundEnd', 'matchEnd']),
    round: z.number().int(),
    hp: z.tuple([z.number(), z.number()]),
    score: z.tuple([z.number(), z.number()]),
    t: z.number(),
    winner: z.number().int().min(-1).max(1),
  }),
  z.object({ k: z.literal('rematch') }),
  // ── upgrade: meccaniche nuove nel duello ──
  // santuario aperto / Cerchio Minimo (lo specchio dell'avversario li apre uguali)
  z.object({ k: z.literal('dom'), a: z.enum(['open', 'circle']), p: v3 }),
  // colpo corpo a corpo andato a segno su di te (lo decide chi colpisce, la vittima lo applica a sé)
  // to: posto della vittima nel tutti contro tutti (assente nel duello: la vittima è l'altro)
  z.object({ k: z.literal('mel'), id: z.string().max(64), dmg: z.number().min(0).max(120), kb: v3, crit: z.boolean(), to: seat.optional() }),
  // ── tutti contro tutti: stato della partita deciso dall'host (un posto per giocatore, null = posto vuoto) ──
  z.object({
    k: z.literal('fm'),
    phase: z.enum(['waiting', 'countdown', 'fight', 'roundEnd', 'matchEnd']),
    round: z.number().int().min(1).max(999),
    hp: z.array(z.number().min(0).max(1000).nullable()).max(MAX_SEATS),
    alive: z.array(z.boolean()).max(MAX_SEATS),
    score: z.array(z.number().int().min(0).max(99)).max(MAX_SEATS),
    t: z.number(),
    winner: z.number().int().min(-1).max(MAX_SEATS - 1),
  }),
]);
export type GamePayload = z.infer<typeof gamePayload>;
export type MatchPayload = Extract<GamePayload, { k: 'match' }>;
export type FfaMatchPayload = Extract<GamePayload, { k: 'fm' }>;

// ───────── stanze "tutti contro tutti" ─────────
// Le stesse "cornici" viaggiano sul collegamento diretto (host ↔ ospite) e dal server al client.
// d (il messaggio di gioco) si valida a parte con gamePayload: una cornice valida con d malformato si scarta.
export const partyFrame = z.discriminatedUnion('c', [
  /** sei entrato: il tuo posto e quelli già occupati */
  z.object({ c: z.literal('welcome'), code: z.string().max(8), you: seat, peers: z.array(seat).max(MAX_SEATS), max: z.number().int().min(2).max(MAX_SEATS) }),
  z.object({ c: z.literal('join'), i: seat }),
  z.object({ c: z.literal('left'), i: seat }),
  z.object({ c: z.literal('full') }),
  /** messaggio di gioco: f = mittente (lo scrive chi inoltra), to = destinatario (assente = tutti) */
  z.object({ c: z.literal('msg'), f: seat.optional(), to: seat.optional(), d: z.unknown() }),
]);
export type PartyFrame = z.infer<typeof partyFrame>;

/** server → client nelle stanze "tutti contro tutti" (oltre a 'hello' ed 'error') */
export const partyServerMessage = z.discriminatedUnion('t', [
  z.object({ t: z.literal('hello'), v: z.number() }),
  z.object({ t: z.literal('error'), code: z.string().max(32) }),
  z.object({ t: z.literal('party'), m: z.unknown() }),
]);

export type PartyClientMessage =
  | { t: 'party-create'; max: number }
  | { t: 'party-join'; code: string }
  | { t: 'party-send'; to?: number; d: GamePayload }
  | { t: 'leave' };
