// Genera (e verifica) la sessione sintetica usata per provare la pipeline mani nel browser senza webcam:
//   tests/fixtures/landmarks/synthetic-basic.json  → caricala dal pannello debug (\) "Carica replay mani…"
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { synthSession } from './helpers/synthHand';

const PATH = 'tests/fixtures/landmarks/synthetic-basic.json';

describe('fixture sintetica', () => {
  it('è aggiornata', () => {
    const session = synthSession([
      ['none', 500],
      ['open', 900],
      ['pinch', 300],
      ['open', 600, { cx: 0.42 }],
      ['fist', 1200, { cx: 0.42 }],
      ['open', 600, { cx: 0.58 }],
      ['victory', 700],
      ['open', 600],
    ]);
    const json = JSON.stringify(session);
    if (!existsSync(PATH) || process.env.UPDATE_FIXTURES) writeFileSync(PATH, json);
    expect(readFileSync(PATH, 'utf8')).toBe(json);
  });
});
