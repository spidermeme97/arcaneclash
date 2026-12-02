# Piano: meccaniche di combattimento ispirate alla ricerca (docs/research/jjk)

Prendiamo le **meccaniche** (risorse, tempismo, domini, corpo a corpo, segni, classi, nemici), non nomi,
personaggi o aspetto dell'opera: tutto ha nomi e grafica originali. Le regole valgono come in `CLAUDE.md`:
regole di gioco pure in `src/combat` (deterministiche, numeri in `rules.ts`), gameplay che consuma solo intenti,
contenuti come dati via `src/sdk.ts`, ogni modulo con test, ogni gesto nuovo con test a mani sintetiche,
stringhe solo in `i18n.ts` (it + en), le impostazioni grafiche non tolgono mai informazioni di gioco.

## Il quadro in una frase per modulo

| Modulo | Cosa aggiunge al gioco | Ispirato a (ricerca) |
|---|---|---|
| **A · Nemici** | maghi nemici nella sandbox (facile / intermedio / difficile) che ti danno la caccia; la tua vita nella sandbox, morte e rinascita | 04 §6 |
| **B · Santuario** | il "dominio": barra Risonanza, zona di 8 s in cui i tuoi incantesimi colpiscono sicuro, esaurimento dopo, scontro tra due santuari, contromisura "Cerchio Minimo" | 02 §4, §6 |
| **C · Presa & Impatto** | corpo a corpo (pugni con mouse o con la mano verso la webcam), seconda risorsa **Vigore**, colpo perfetto **Scintilla** (×2,5 a tempo), **Eco** (secondo impatto ritardato), armi come dati | 01 §4, 03 §7 |
| **D · Segni e classi** | segni originali a una mano, **Intonazione** (2–3 pose prima di un lancio = lancio più forte), classi/loadout (Tiratore, Lottatore, Custode) | 04 §3–5 |

Fase successiva (non in questo giro): Patti (voti scelti prima del duello), Respiro (cura a canale),
Guscio (difesa dagli attacchi inevitabili), Dichiarazione (rivelare la regola per un bonus), Zona del Patto,
Eco/Ombre Fedeli (copia ed evocazioni), classi Evocatore e Copista, nemici che usano il Santuario e il
corpo a corpo, duello online con le meccaniche nuove.

## Agganci comuni (già nel codice, li usano tutti)

1. **Potenza dei lanci** — `SpellSystem.addPowerModifier(fn)`: `fn({ spell, castId, casterId, charge, local })`
   ritorna un moltiplicatore del danno (1 = niente). `CombatSystem.hit` lo applica a tutti i colpi di quel
   lancio (`setCastPower`/`powerOf`). Lo usano Scintilla sui lanci caricati, Intonazione, classi, difficoltà.
2. **Evento di lancio** — `game.events.on('spell.cast', { spellId, casterId, charge, castId, point })`.
   Lo usa il Santuario per il colpo garantito.
3. **Gesti dei contenuti** — una sequenza (in `content/gestures/*.ts`) che emette `gesture.<id>` produce
   l'intento `{ type: 'gesture', id, hand, strength }` in `input.frame.events`. Niente modifiche a HandInput.
4. **Azioni da tastiera** — `actions` in `content/bindings/kbm.default.ts` (già assegnate:
   `domain` X, `minimal-circle` Z, `melee` T / tasto centrale, `weapon-next` B, `chant` H) producono
   `{ type: 'action', id, phase: 'begin' | 'end' }`.
5. **Barre del HUD** — `hud.meters.get(id, { label, color, order })` → `.set({ value, text, pulse, dim })`,
   `.show(bool)`. Id riservati: `player-hp` (A), `resonance` (B), `vigor` (C), `chant` (D).
6. **Bersagli e combattenti** — un nemico/creatura si registra in `S.targets` (colpibile dagli incantesimi,
   spinte dei campi di forza) e in `S.combat.ensure(id, { maxHp })` (vita, aure, numeri volanti, evento
   `death`). Vedi `src/gameplay/creatures/creatures.ts` come esempio completo.

## Proprietà dei file (chi tocca cosa)

Ogni modulo lavora nei **suoi** file nuovi. Nei file condivisi scrive **solo sotto il suo segnaposto**
(`// ── modulo X: … (aggiungi qui sotto) ──`), con modifiche piccole e mirate:
`src/systems/ui/i18n.ts` (blocco it e blocco en), `src/combat/rules.ts`, `src/combat/index.ts`, `src/sdk.ts`,
`src/game/settings.ts` (schema e default), `src/game/context.ts` (registri e servizi), `src/game/app.ts`
(registri, servizi, sistemi del ciclo), `content/index.ts`, `src/systems/ui/styles.css`.

| Modulo | File nuovi (esempi) | Altri file esistenti che può toccare |
|---|---|---|
| A | `src/combat/enemyAi.ts`, `src/gameplay/enemies/*`, `src/gameplay/playerVitals.ts`, `content/enemies/*` | `src/gameplay/modes/sandbox.ts`, `src/systems/ui/screens.ts` (solo la scelta dei nemici nella schermata dei luoghi) |
| B | `src/combat/domain.ts`, `src/gameplay/domain/*`, `content/gestures/domain.ts` | — |
| C | `src/combat/vigor.ts`, `src/combat/melee.ts`, `src/gameplay/melee/*`, `content/weapons/*`, `content/gestures/melee.ts` | `src/systems/player/controller.ts` (solo il costo in Vigore dello scatto, con un aggancio) |
| D | `src/combat/chant.ts`, `src/gameplay/chant/*`, `src/gameplay/classes/*`, `content/gestures/signs.ts`, `content/classes/*` | `src/gameplay/spells/runtime.ts` (solo un filtro degli incantesimi disponibili per la classe), `tests/helpers/synthHand.ts` (pose nuove), `src/systems/ui/screens.ts` (solo la scelta della classe) |

## Contratti tra i moduli

- **Vita del giocatore (A)**: nella sandbox il giocatore è il bersaglio `'local'` (come nell'allenamento):
  colpito dai nemici perde vita; a zero cade, rinasce dopo 3 s al punto di vista più lontano dai nemici.
  Senza nemici attivi la sandbox resta com'è (niente vita mostrata).
- **Nemici (A)** lanciano incantesimi veri con `spells.castRemote({ casterId: 'enemy:<n>', … })` e lo
  annunciano (bagliore di carica, come il rivale del duello). Sono bersagli e combattenti (`enemy:<n>`).
  Il loro cervello è puro (`src/combat/enemyAi.ts`) e la difficoltà è un dato (reazione, errore di mira,
  schivata, parata, frequenza dei lanci). API esposta per la fase successiva: nessuna richiesta agli altri.
- **Santuario (B)** espone il servizio `S.domains` con `tryActivate(casterId, center)`,
  `tryMinimalCircle(casterId)`, `activeAt(point)`: i nemici lo useranno nella fase successiva.
  Colpo garantito: durante il santuario di X, ogni lancio di X (evento `spell.cast`) colpisce tutti i bersagli
  ostili dentro la zona con un danno base × potenza del lancio; chi è nel suo Cerchio Minimo non subisce il
  colpo garantito. Dopo: esaurimento (niente lanci per qualche secondo, aura `silence`).
- **Presa & Impatto (C)**: pugno = colpo a cono davanti al giocatore contro i bersagli (`S.targets`), con
  `Hit` normale (quindi funziona su creature, nemici e manichini). Il Vigore è una risorsa del giocatore
  (servizio `S.vigor` o dentro il sistema melee) e costa per pugni e scatto. Scintilla: finestra di tempismo
  pura in `src/combat/melee.ts`; per gli incantesimi caricati usa `addPowerModifier`.
- **Segni e classi (D)**: Intonazione = sequenza di 2–3 pose entro un tempo → livello 1–3 → il **prossimo**
  lancio del giocatore ha potenza ×1,2/×1,4/×1,7 (`addPowerModifier`); si annulla se il giocatore viene
  colpito (evento `combat` di tipo `damage` sul giocatore). Con la tastiera: tieni premuto H (più a lungo =
  livello più alto). Classe = dati (`defineClass`: incantesimi disponibili, modificatori di vita/vigore/
  potenza); scelta nella schermata dei luoghi, salvata nelle impostazioni.

## Qualità richiesta (per ogni modulo)

- TypeScript strict, niente `any`, niente allocazioni nei cicli per-frame.
- Test Vitest per ogni modulo puro e per ogni gesto nuovo (mani sintetiche).
- `npm run check` verde nel proprio ramo; prova nel browser (menu → sandbox → lancio) se possibile.
- Commenti e stringhe in italiano, come il resto del progetto.

## Ordine e integrazione

1. I quattro moduli si sviluppano **in parallelo**, ognuno nel suo ramo git (worktree separato).
2. Integrazione: si uniscono i rami uno alla volta su `main`, `npm run check` dopo ognuno, poi prova nel
   browser di tutto insieme (sandbox con nemici, santuario, pugni, intonazione, classi).
3. Fase successiva: i nemici usano santuario e corpo a corpo; le proposte rimaste (vedi sopra).
