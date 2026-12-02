# ArcaneClash — regole per l'agente

- Prima di ogni task leggi `docs/PRD.md` (sezioni 7–10 = contratti) e `README.md` ("Come aggiungo…").
- TypeScript strict, niente `any`, niente allocazioni nei loop per-frame (riusa vettori e buffer).
- `src/kernel` non importa three, rapier, mediapipe né il resto del gioco.
- `src/combat` (vita, mana, aure, danno, regole di lancio) è puro e deterministico: importa solo sé stesso e `src/kernel`, niente `Math.random`/`Date.now`. Le regole di gioco nuove vanno lì, non nelle modalità. Numeri da ritoccare in `src/combat/rules.ts`.
- Le impostazioni grafiche possono togliere decorazioni ma mai informazioni su cui il giocatore reagisce (vita, mana, aure, carica dell'avversario).
- `content/**` usa solo `src/sdk.ts`. Un nuovo incantesimo deve essere SOLO un file in `content/spells/`.
- Il gameplay consuma solo intenti (`InputFrame`), mai eventi di dispositivo o landmark.
- Mai modificare corpi Rapier dentro una callback di Rapier: usa `PhysicsAdapter.queryBall/forEachActive`, che raccolgono prima.
- Tutto ciò che arriva dalla rete passa da `src/net/protocol.ts` (Zod). Il server non esegue logica di gioco.
- Ogni modulo nuovo ha test Vitest; ogni gesto nuovo ha un test con mani sintetiche (`tests/helpers/synthHand.ts`).
- Prima di dire "fatto": `npm run check` verde, poi prova nel browser (menu → sandbox → lancio).
- Versioni di three, rapier e @mediapipe/tasks-vision bloccate: aggiornale solo in un branch dedicato.
- Stringhe UI solo in `src/systems/ui/i18n.ts` (it + en).
