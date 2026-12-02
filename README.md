# ArcaneClash

Sandbox magico in prima persona nel browser (three.js + Rapier + MediaPipe). Gli incantesimi si lanciano con mouse e tastiera **oppure con le mani davanti alla webcam**. C'è anche il **duello 1 contro 1** tra due browser e il **tutti contro tutti** fino a 6 maghi con un codice stanza.

Questo è lo **scheletro**: motore, sistemi e strumenti sono completi e testati, mentre contenuti e grafica sono volutamente sostituibili. Incantesimi, gesti, temi grafici, mondi, strutture e modalità sono moduli: per aggiungerne uno basta un file, senza toccare il motore.

---

## Avvio rapido

Requisiti: **Node 20+** e un browser desktop recente (Chrome o Edge consigliati).

```bash
npm install          # installa e copia i WASM di MediaPipe in public/
npm run dev          # gioco su http://localhost:5173 + server del duello (porta 8787, via proxy)
```

Altri comandi:

| Comando | Cosa fa |
|---|---|
| `npm start` | build di produzione + server unico su `http://localhost:8080` (gioco + duello su `/ws`) |
| `npm test` | 54 test (kernel, gesti, contenuti, builder, server, protocollo) |
| `npm run check` | typecheck + test + verifica dei confini tra moduli (da usare in CI) |
| `npm run fetch-model` | scarica il modello delle mani in `public/models/` per non dipendere dal CDN di Google |

## Grimorio e magie

Prima di una partita (sandbox o duello) si sceglie il **grimorio**: 4 magie principali (anello interno della ruota, tasti 1-4) e 2 secondarie (anello esterno, tasti 5-6), con **10 punti** da spendere (ogni magia costa da 1 a 3, campo `cost` in `content/spells`). Le vecchie classi sono diventate scelte rapide. Le regole pure sono in `src/combat/grimoire.ts`, il collegamento in `src/gameplay/grimoire/`, la schermata in `src/systems/ui/grimoirePicker.ts`.

Magie del grimorio esteso (un file ciascuna in `content/spells/`): Sfera Cremisi, Soglia, Taglio Sottile, Ventaglio di Lame, Parola Vincolante, Scambio, Segugio d'Ombra, Chiodo Risonante. Le primitive nuove (`stillField`, `recoil`, `swap`, `nail`, `nailPlant`) sono in `src/gameplay/effects/arcana.ts`; il proiettile ha `homing`/`hug`, il campo di forza ha `dps`.

## Online (Render)

Il file `render.yaml` descrive un unico servizio web gratuito su [Render](https://render.com): installa, scarica il modello delle mani, compila il gioco e avvia `server/server.mjs`, che serve il gioco e il duello online su `/ws` dallo stesso indirizzo. A ogni push su `main` Render ridistribuisce da solo.

Per attivarlo: su Render, **New → Blueprint**, scegli questo repository e conferma. Il piano gratuito si addormenta dopo 15 minuti senza visite: la prima apertura dopo una pausa impiega circa un minuto.

## Online (GitHub Pages)

Il workflow `.github/workflows/pages.yml` pubblica il gioco su GitHub Pages a ogni push su `main`. Lì non c'è il server: il duello online va **direttamente tra i due browser** (WebRTC con PeerJS; il broker pubblico di PeerJS serve solo a farli incontrare). Codice stanza, link e partita rapida funzionano come col server. Per far passare il duello dal server su Render, imposta la variabile del repository `DUEL_SERVER` (es. `wss://arcaneclash.onrender.com/ws`).

In generale il gioco usa il server del duello se risponde (`/ws` sullo stesso indirizzo) e, se non c'è, passa da solo al collegamento diretto. Su reti molto chiuse (alcune reti aziendali o mobili) il collegamento diretto può non riuscire: lì serve il server.

### Duello tra due browser
1. Avvia `npm run dev` (oppure `npm start`).
2. Nel browser A: **Duello → Crea una stanza**. Il link `?duel=CODICE` viene copiato negli appunti.
3. Nel browser B apri il link, oppure inserisci il codice e premi **Entra**.
4. Per giocare su due computer diversi usa `npm start` e apri `http://IP-DEL-PC:8080` dall'altro computer.

> ⚠️ **Webcam su rete locale**: i browser permettono la webcam solo su **HTTPS** o su `localhost`. Su `http://192.168.x.x` il duello con mouse e tastiera funziona, quello con le mani no. Per le mani su due PC servono HTTPS (hosting tipo Render, Fly o Railway, oppure un tunnel come `cloudflared`) o, solo per test, il flag di Chrome `--unsafely-treat-insecure-origin-as-secure`.

Senza un secondo giocatore puoi usare **Duello → Allenamento contro il rivale**, un bot che usa lo stesso protocollo di rete.

### Tutti contro tutti (fino a 6 maghi)
1. Nel browser A: **Duello → Crea una stanza per tutti**. Il codice resta in alto per tutta la partita (un tocco copia il link `?ffa=CODICE`).
2. Gli amici aprono il link, oppure inseriscono il codice sotto **Tutti contro tutti** e premono **Entra**.
3. Con almeno 2 maghi la partita parte da sola dopo 20 secondi dall'ultimo arrivo (a stanza piena subito; l'host può premere **R** per partire prima). Vince il round l'ultimo in piedi, la partita chi vince 2 round. Chi arriva a round iniziato guarda e gioca dal round dopo.

Come funziona la rete: **a stella**. Ogni ospite parla solo con chi ha creato la stanza (l'host), che inoltra i messaggi agli altri col mittente vero (`src/net/partyHub.ts`); col server lo stesso smistamento lo fa `server/rooms.mjs`. L'host fa girare le regole (`src/combat/ffa.ts`: sala, fasi, chi è fuori, punti) e manda lo stato a tutti; come nel duello, ogni giocatore decide se è stato colpito. Se l'host esce la partita finisce. Posti per stanza: `PARTY_SEATS` in `src/net/party.ts` (il protocollo ne regge fino a 8); numeri della partita: `FFA_RULES` in `src/combat/rules.ts`.

---

## Comandi

**Mouse e tastiera**: WASD muoversi · mouse guardare · click sinistro lanciare (tieni premuto per caricare) · click destro annullare · 1–9 o rotella per scegliere · **Tab/F** ruota incantesimi · Spazio saltare · Shift correre · Q/E ruotare · **G** cambiare punto di vista · **V** prima/terza persona · **R** ripristinare la scena (nel duello: rivincita) · Esc (o il pulsante ☰ in alto a sinistra, anche su telefono) pausa: impostazioni, aiuto, torna al menu · M muto · `\` pannello debug · **K** registrare le mani.

**Mani** (webcam):

| Gesto | Effetto |
|---|---|
| ✋ Mano aperta alzata per 0,3 s | **Aggancia** il controllo (niente lanci accidentali) |
| Muovere la mano | Mirare. Vicino ai bordi la visuale ruota. |
| 👌 Pizzico o ✊ pugno | **Lanciare**. Tieni il gesto per caricare, riapri la mano per rilasciare. |
| ✌️ Segno V tenuto | Apre la **ruota incantesimi**: sposta la mano verso quello che vuoi e cambia posa per confermare |
| Mano fuori inquadratura per ~1,5 s | Sgancia il controllo |

Pensato per giocare **fermi**, con la mano destra per le magie e la sinistra libera sulla tastiera (WASD e Q/E) per camminare tra i punti di vista.

---

## Meccaniche di combattimento (sandbox)

Ispirate alla ricerca in `docs/research/jjk/`, con nomi e aspetto originali; il piano è in `docs/PIANO.md`.

| Cosa | Tastiera | Mani |
|---|---|---|
| **Nemici** (Sandbox → riga "Nemici": facile / intermedio / difficile, anche dalla pausa) | — | — |
| **Classe** (Sandbox → Libera, Tiratore, Lottatore, Custode) | — | — |
| **Santuario**: 8 s in cui i tuoi incantesimi colpiscono sicuro chi è nella zona (serve la barra Risonanza piena; dopo, esaurimento) | X | palme unite ferme, poi aperte di scatto con i palmi verso lo schermo |
| **Cerchio Minimo**: bolla che annulla il colpo garantito di un Santuario nemico | Z | mano aperta a coppa, palmo in su |
| **Pugno** (combo leggero, leggero, pesante + Eco); ripremi quando l'anello si accende = **Scintilla** ×2,5 | T o tasto centrale | pugno chiuso spinto di scatto verso la webcam (jab) |
| **Arma successiva** (mani nude, Lama del Vuoto, Catena del Pellegrino, Guanto Granitico) | B | — |
| **Intonazione**: il prossimo incantesimo è più forte (×1,2 / ×1,4 / ×1,7); si perde se ti colpiscono | tieni premuto H | segni Corna → Onda (→ Radice tenuta) |

Le barre in basso mostrano Vita (solo con i nemici), Vigore (si spende per pugni e scatto), Risonanza e Intonazione.
Per aggiungere: un livello di nemici `content/enemies/`, un'arma `content/weapons/`, una classe `content/classes/`, un segno `content/gestures/signs.ts`.

## Architettura in breve

```
content/            ← COSA cambia spesso: incantesimi, temi, mondi, gesti, associazioni tasti/gesti
src/sdk.ts          ← unica API che i contenuti possono usare (schemi Zod + define*)
src/kernel/         ← loop a passo fisso, eventi tipizzati, plugin, servizi, registri, impostazioni
src/combat/         ← nucleo di combattimento PURO: vita, mana, aure, pipeline del danno, regole di lancio
src/adapters/       ← three.js, Rapier, MediaPipe, WebAudio (cambiare libreria = riscrivere un adattatore)
src/systems/        ← input→intenti, pipeline gesti, giocatore, mondo procedurale, distruzione, VFX, UI
src/gameplay/       ← runtime incantesimi + primitive di effetto, bersagli, modalità (menu, sandbox, duello)
src/net/            ← protocollo validato + collegamento (WebSocket o bot)
server/             ← stanze del duello (logica pura) + server HTTP/WebSocket
tests/              ← test + mani sintetiche + fixture di sessioni registrate
```

I principi completi sono nel PRD (`docs/PRD.md`). Quelli che contano ogni giorno:

1. **Dispositivi → Intenti → Gameplay.** Gli incantesimi ricevono solo `cast begin/release/cancel` e una mira. Non sanno se arrivano da mouse, mani, replay o rete.
2. **Incantesimi = dati.** Ogni incantesimo combina primitive già pronte: `projectile`, `explosion`, `forceField`, `freeze`, `beam`, `ward`, `scorch`, `regrow`, `rewind`, `fx`.
3. **Mondo ≠ aspetto.** La ricetta del mondo dice cosa c'è e dove, il tema decide come appare. Il tema si cambia mentre giochi.
4. **Simulazione a passo fisso (60 Hz)**, separata dal rendering.
5. **Tutto ciò che arriva da fuori viene validato**: contenuti con Zod, messaggi di rete con Zod, impostazioni con schema versionato.
6. **Le regole del combattimento stanno in un posto solo** (`src/combat/`, ispirato al nucleo `src/sim` di world-of-claudecraft, MIT). Ogni mago, bot o bersaglio è un *combattente* con vita, mana e aure; il nucleo non importa grafica né rete e non usa `Math.random` né l'orologio (lo controlla `npm run check`). Il servizio `S.combat` (`src/gameplay/combat.ts`) fa da ponte e pubblica ogni evento sul bus come `'combat'`.

### Regole del combattimento (duello)

| Regola | Come funziona | Dove si cambia |
|---|---|---|
| Vita e mana | 100 e 100. Il mana rigenera 10/s, ma per 2 s dopo una spesa solo il 30% (chi spamma resta a secco) | `src/combat/rules.ts` |
| Ordine dei controlli | morto → stordito → silenziato → ricarica/cariche → ricarica globale (0,2 s) → mana; ogni rifiuto ha il suo motivo | `src/combat/casting.ts` |
| Coda di lancio | un lancio negato per ricarica che sarebbe pronto entro 0,3 s parte da solo | `CAST_QUEUE_WINDOW_S` |
| Cariche | `charges: 2` = due lanci di fila, poi una carica torna ogni `cooldown` | campo dell'incantesimo |
| Pipeline del danno | vulnerabilità per scuola → scudi assorbenti → vita → rottura del ghiaccio → morte | `src/combat/damage.ts` |
| Aure | un solo meccanismo per bruciature (`dot`), cure (`hot`), rallentamenti, congelamento (`root`), stordimento, silenzio, scudi (`absorb`), velocità; la stessa aura dallo stesso mago si rinnova, non si somma | `src/combat/auras.ts` |
| Ritorni decrescenti | stordimento/congelamento/silenzio ripetuti durano 1, ½, ¼, poi immune per 15 s | `DR_FACTORS` |
| Colpito mentre carichi | perdi il 25% della carica; stordito o silenziato perdi carica e canale | `CHARGE_PUSHBACK` |
| Sandbox e allenamento | mana spento (si impara senza pensare alle risorse) | `DuelMode` imposta `DUEL_RULES` |

---

## Come aggiungo…

**…un incantesimo**: crea `content/spells/meteora.ts`. Non devi registrarlo da nessuna parte e in sviluppo si ricarica al volo.
```ts
import { defineSpell } from '../../src/sdk';
export default defineSpell({
  id: 'meteora', name: { it: 'Meteora', en: 'Meteor' }, icon: '☄️', color: '#ff7040', slot: 9,
  cooldown: 2, cast: { mode: 'charge', maxCharge: 1.5 }, aim: { kind: 'point', maxDistance: 80 },
  modes: ['sandbox'],
  effects: [{ type: 'explosion', radius: (c) => 4 + 6 * c.charge, force: (c) => 12 + 20 * c.charge, shake: 1 }],
});
```

**…uno stato (bruciatura, rallentamento, stordimento…) a un incantesimo**: aggiungi `auras` al suo file. Valori e durate possono dipendere dalla carica, come gli effetti. Con `maxStacks` + `atMaxStacks` un'aura che si accumula si trasforma in un'altra:
```ts
school: 'frost', mana: 14,
auras: [{ id: 'chill', kind: 'slow', duration: 3, value: 0.18, maxStacks: 3,
          atMaxStacks: { id: 'frozen', kind: 'root', duration: 1.4, value: 0, breakOnDamage: 12 } }],
```
Per un colpo più forte contro un bersaglio con un certo stato: `bonusVs: { kind: 'root', mult: 1.6, consume: true }`. Un tipo di aura nuovo si aggiunge in `src/combat/types.ts` (`AURA_KINDS`) e si gestisce in `auras.ts`.

**…una primitiva di effetto nuova** (ad esempio un fulmine a catena): `definePrimitive({ type, schema, spawn })` in `src/gameplay/effects/` e aggiungila ad `ALL_PRIMITIVES`.

**…un tema grafico**: copia `content/themes/golden-hour.ts`, cambia `id` e colori. Comparirà da solo in Impostazioni → Stile grafico.

**…un gesto**: aggiungi un `definePose` in `content/gestures/poses.ts` (condizione sulle feature della mano). Le sequenze temporali, cioè macchine a stati con nome, stanno in `content/gestures/sequences.ts`.

**…un altro modo di scegliere gli incantesimi con le mani**: in `content/bindings/hands.default.ts` sostituisci `selector: { type: 'radial', … }` con `{ type: 'finger-count', holdMs: 400 }` (mostri N dita per scegliere l'incantesimo N).

**…una struttura** (ponte, mulino…): un `defineBuilder` in `src/systems/worldgen/builders/`. È una funzione pura: parametri + seed → lista di pezzi. Poi usala in un mondo.

**…un mondo o una mappa**: `content/worlds/nome.ts` con seed, terreno, vegetazione, strutture e punti di vista. Con `sandbox: { order, description }` compare nella scelta del luogo della sandbox (Periferia, Città…); `paved: { radius }` lastrica il centro (piazze); `creatures: [{ kind, count, at, radius }]` ci mette degli animali.

**…una creatura** (animale da inseguire nella sandbox): `content/creatures/nome.ts` con `defineCreature` (vita, velocità, comportamento `herd` / `skittish` / `giant`, modello `bison` / `stag` / `giant`, colori). Il cervello è puro e testato in `src/combat/creatures.ts`, i numeri da ritoccare in `src/combat/rules.ts` (`CREATURE_*`). Le creature sono bersagli e combattenti come i bot: gelo, fuoco, numeri volanti, tornado e singolarità funzionano anche su di loro.

**…materiali dei pezzi**: oltre a mattone, pietra, legno e tegola ci sono vetro (`glass`), fieno (`hay`, brucia) e intonaco (`plaster`). Le strutture nuove devono stare in piedi da sveglie: lo controlla `tests/builders-physics.test.ts` con la fisica vera.

**…una modalità** (orda, tiro al bersaglio…): una classe che implementa `GameMode` (`enter/exit/update`), registrata in `src/game/app.ts`.

---

## Debug e test delle mani senza webcam

- `\` apre il pannello debug: tema, velocità del tempo, corpi attivi, **soglie dei gesti dal vivo**, caricamento di replay delle mani e copia dei log.
- **K** in modalità mani registra una sessione: vengono salvate solo coordinate, mai immagini. Il file JSON si può ricaricare dal pannello e il gioco si comporta come se la webcam fosse accesa.
- `tests/fixtures/landmarks/synthetic-basic.json` è una sessione sintetica (aggancio → pizzico → pugno caricato → ruota) già pronta da caricare.
- Le statistiche (Impostazioni → Mostra statistiche) riportano fps, draw call, corpi attivi, Hz e ms del tracking, pose e stati delle sequenze.

---

## Cosa è già verificato

- `npm run check`: typecheck, 256 test (35 sul combattimento: danno, aure, ritorni decrescenti, mana, cariche, traccia deterministica), confini tra moduli e determinismo del nucleo rispettati.
- Prova in Chrome headless (dicembre 2026): duello col rivale e tra due browser con vita, mana, aure, numeri volanti; danno di una bruciatura riferito dalla vittima all'host identico sui due client (71/100); sandbox e i 3 allenamenti senza errori in console; layout del telefono in orizzontale.
- Prova in Chrome headless: menu, sandbox, distruzione del cottage (428 pezzi svegliati da una palla di fuoco), tornado e singolarità sul castello, riavvolgimento, cambio tema dal vivo (3 temi), duello contro il bot fino al "Round perso".
- **Pipeline mani end-to-end** con una sessione registrata: aggancio, pizzico che lancia, pugno che carica e rilascia, ruota con il segno V.
- **Duello reale tra due browser** tramite il server: stanza, ingresso, conto alla rovescia, colpo di palla di fuoco calcolato dalla vittima e applicato dall'host (vita 100 → 64 su entrambi i client), con rinculo.

## Limiti noti e prossimi passi (in ordine di priorità)

1. **MediaPipe gira sul thread principale**, con back-pressure: un frame alla volta e quelli in eccesso vengono scartati. Il passo successivo è spostarlo in un Web Worker: basta una nuova classe che implementi `HandSource`.
2. **Renderer WebGL** (`WebGLRenderer` + EffectComposer): è più stabile oggi. Il PRD prevede `WebGPURenderer`/TSL, e il passaggio riguarda solo `src/adapters/render/`.
3. **Incantesimi canalizzati remoti** (vento, tornado dell'avversario) usano la mira iniziale e non la seguono. Serve un messaggio `aim` a 10–20 Hz.
4. **Taglio (Cleave)** non c'è ancora: serve una primitiva `slice` (taglio di box con un piano).
5. **Duello**: niente riconnessione automatica. L'autorità sul danno è della vittima, quindi va bene tra amici ma non contro i bari. In futuro: WebRTC P2P e server autoritativo per le partite pubbliche.
6. **Mobile** non supportato.
7. Il modello del mago e la mano sono procedurali e volutamente semplici: si sostituiscono senza toccare il resto. Alberi, rocce, cespugli e sottobosco usano i modelli di `public/props/nature.glb` (vedi `src/adapters/render/props.ts`); se il file manca, il mondo torna alle forme procedurali.

## Licenze
Il codice del progetto è proprietario (`UNLICENSED`). Le dipendenze hanno licenze proprie: three.js (MIT), Rapier (Apache-2.0), MediaPipe (Apache-2.0), zod (MIT), ws (MIT). Non è incluso codice né sono inclusi asset di Small Magic. I modelli 3D di decoro (Quaternius, CC0) e i caratteri (OFL) sono elencati in `CREDITS.md`.
