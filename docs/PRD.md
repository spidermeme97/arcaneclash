# PRD — "Manomagia" (nome provvisorio)
### Sandbox magico in prima persona, nel browser, controllato con le mani tramite webcam

| Campo | Valore |
|---|---|
| Versione documento | 1.0 |
| Data | 30 novembre 2026 |
| Stato | Bozza per sviluppo dello scheletro (M0) |
| Riferimento | *Small Magic* di Blendi (patch.gg), MIT |
| Target piattaforma | Desktop browser (Chrome/Edge prima, poi Firefox/Safari) |
| Filosofia | **Scheletro solido + contenuti intercambiabili**: grafica, incantesimi, gesti, mondi e modalità sono plugin/dati, non codice del motore |


> ## Aggiornamento 30/11/2026 — decisioni prese e stato dello scheletro
>
> | Domanda aperta (§20) | Decisione |
> |---|---|
> | Open source? | **No**, codice proprietario. |
> | Duello | **Sì, dall'inizio**: 1v1 tra due browser separati (server WebSocket incluso) + allenamento contro un bot. |
> | Stile grafico | Tre temi intercambiabili al volo: *Ora d'oro* (pittorico caldo), *Notte arcana*, *Acquerello*. Ispirati ai mondi dipinti dei giochi fatti con Claude Fable 5.2. |
> | Movimento | Si gioca **da fermi** con **punti di vista** (tasto G). Si può già camminare con WASD e Q/E, con la mano sinistra sulla tastiera e la destra per le magie. |
> | Selezione incantesimi | **Ruota radiale** (segno ✌️). Strategia intercambiabile: `finger-count` è già implementata. |
> | Mano 3D | **Procedurale**. |
>
> **Scostamenti consapevoli dallo stack del §7.3** (da rivedere nelle prossime milestone):
> - Rendering con `WebGLRenderer` + EffectComposer invece di `WebGPURenderer`/TSL: è più stabile oggi, e il cambio riguarda solo `src/adapters/render`.
> - MediaPipe gira sul thread principale con back-pressure, non ancora in un Web Worker: il contratto `HandSource` permette lo spostamento senza toccare il resto.
> - Niente ECS formale: kernel con servizi tipizzati, sistemi a fasi e plugin. Un ECS si potrà aggiungere dietro la stessa facciata se le entità crescono.
> - Rete: relay WebSocket con autorità dell'host su fasi e punteggio e autorità della vittima sui colpi. WebRTC P2P è il passo successivo.

---

## Indice

1. [Contesto e analisi del riferimento](#1-contesto-e-analisi-del-riferimento)
2. [Visione, obiettivi, non-obiettivi](#2-visione-obiettivi-non-obiettivi)
3. [Utenti e casi d'uso](#3-utenti-e-casi-duso)
4. [Esperienza di gioco](#4-esperienza-di-gioco)
5. [Requisiti funzionali](#5-requisiti-funzionali)
6. [Requisiti non funzionali e budget](#6-requisiti-non-funzionali-e-budget)
7. [Architettura](#7-architettura)
8. [Hand tracking: progettazione dettagliata](#8-hand-tracking-progettazione-dettagliata)
9. [Sistema incantesimi](#9-sistema-incantesimi)
10. [Fisica e distruzione](#10-fisica-e-distruzione)
11. [Mondo procedurale e sistema di temi (grafica intercambiabile)](#11-mondo-procedurale-e-sistema-di-temi)
12. [Rendering, VFX, audio, UI](#12-rendering-vfx-audio-ui)
13. [Robustezza: errori, fallback, test, osservabilità](#13-robustezza)
14. [Scalabilità ed estendibilità: "come aggiungo X"](#14-scalabilità-ed-estendibilità)
15. [Multiplayer (Duello) — predisposizione](#15-multiplayer-duello--predisposizione)
16. [Roadmap e criteri di accettazione](#16-roadmap-e-criteri-di-accettazione)
17. [Rischi e mitigazioni](#17-rischi-e-mitigazioni)
18. [Metriche di successo](#18-metriche-di-successo)
19. [Sviluppare con Claude: metodo di lavoro](#19-sviluppare-con-claude)
20. [Domande aperte](#20-domande-aperte)
21. [Appendici](#21-appendici)

---

## 1. Contesto e analisi del riferimento

### 1.1 Cos'è Small Magic (stato al 30/11/2026)

- Sandbox da mago in prima persona, nel browser, creato da **Blendi** (co-fondatore di patch.gg) con **Claude Fable 5.2**; prima versione in circa un giorno.
- Al lancio: 7 incantesimi, circa **1.800 pezzi fisici** distruttibili, **zero modelli 3D o texture per l'ambiente** ("it's ALL CODE"). Il mago e le sue animazioni vengono da Mixamo, la musica da Kevin MacLeod.
- Stack dichiarato: **three.js**. Il motore fisico non è dichiarato pubblicamente.
- Codice **open source (MIT)**, remixabile su patch.gg (`patch.gg/play/blendi/small-magic`).
- Versione 2.1.0 (27/11): 9 incantesimi selezionabili con i tasti 1–9 — Fire, Frost, Wind, Growth, Explosion, Singularity, Tornado, Time (riavvolge ciò che hai rotto), Cleave (rallenta il tempo, tracci una linea, al rilascio taglia gli oggetti) + Gather aggiunto dopo. Tasto R per resettare.
- Modalità **Duello** 1v1 al meglio di 3 round: con un amico via link, matchmaking rapido o allenamento contro un avversario controllato dal gioco.
- Requisiti emersi dai test: accelerazione hardware obbligatoria; caricamento lento (~20 s fino al menu + ~10 s per entrare nel sandbox); download ~19 MB.
- **Modalità con le mani (28–29/11)**: sperimentale, non ancora rilasciata. Dai video si vede: anteprima della webcam in un riquadro con **lo scheletro della mano disegnato sopra** (il tipico scheletro a 21 punti dei modelli tipo MediaPipe), una **mano 3D in prima persona** che replica la posa reale, e suggerimenti a schermo come *"Hold a hand up"*, *"Point to bring out the cut"*, *"Drag, and let go to cut"*. Quindi l'interazione è: **alza la mano per agganciare → punta per mirare → trascina → rilascia per lanciare**.

> ⚠️ La libreria di tracking usata da Blendi non è confermata pubblicamente. Lo scheletro a 21 punti è compatibile con MediaPipe Hand Landmarker, che resta comunque la scelta più solida per il web (vedi §7.3).

### 1.2 Cosa impariamo dal riferimento

| Lezione | Implicazione per noi |
|---|---|
| "Tutto in codice" funziona ed è leggero | Mondo procedurale e materiali shader-based → grafica sostituibile cambiando parametri/temi, non asset |
| 1.800 pezzi fisici = spettacolo, ma pesa | Serve un **budget di corpi attivi** con sleeping, pooling e "congelamento" dei detriti |
| Caricamento di 30 s è un punto debole | Obiettivo: **< 8 s al menu**, caricamento lazy di tracking e audio |
| Gli input mani sono "ancora sperimentali" | Le mani devono essere **un dispositivo di input in più**, mai l'unico. Tastiera e mouse sempre disponibili |
| La parte difficile è tradurre i landmark 2D in una mano 3D e in gesti stabili | Pipeline dedicata: filtro → feature → riconoscitori con isteresi → intenti; registrazione e replay per i test |
| Duel e Cleave aggiunti in pochi giorni | Gli incantesimi e le modalità devono essere **moduli aggiungibili senza toccare il motore** |

### 1.3 Licenze, se si riusa codice del riferimento
- Codice Small Magic: MIT → si può studiare e riusare **mantenendo la nota di copyright/licenza**.
- Asset Mixamo e musica di Kevin MacLeod hanno **licenze proprie** (MacLeod: in genere CC BY, attribuzione obbligatoria). Non ereditarli senza verificarle.
- Nome, logo e identità visiva del nostro gioco devono essere originali.

---

## 2. Visione, obiettivi, non-obiettivi

### 2.1 Visione
> *"Alzi la mano davanti alla webcam e diventi un mago."* Un sandbox fisico immediato, da aprire con un link, dove i gesti reali diventano incantesimi spettacolari — costruito su uno scheletro che permette di cambiare stile grafico, incantesimi, gesti e modalità senza riscrivere il motore.

### 2.2 Obiettivi di prodotto
- **O1** — Il primo incantesimo lanciato con le mani entro **60 secondi** dall'apertura del link (inclusa la calibrazione).
- **O2** — Gesti affidabili: ≥ **95% di riconoscimento corretto** e < **1 falso positivo al minuto** a mano ferma, in condizioni di luce normali.
- **O3** — **60 fps** su un portatile di fascia media (GPU integrata recente) in sandbox con distruzione attiva.
- **O4** — Tastiera, mouse e gamepad sempre equivalenti alle mani (accessibilità + fallback).

### 2.3 Obiettivi di ingegneria (il cuore della richiesta)
- **E1 Modularità** — Aggiungere un incantesimo, un gesto, un tema grafico o un mondo = **aggiungere un file di contenuto** + registrarlo. Zero modifiche al core.
- **E2 Scalabilità** — Architettura che regge 9 → 50 incantesimi, 1 → N mondi, singolo giocatore → duello online, senza riscritture.
- **E3 Robustezza** — Nessun crash per assenza di camera/WebGPU/permessi; degradazione progressiva; test automatici deterministici anche per il riconoscimento gesti.
- **E4 Velocità di iterazione** — Hot reload di incantesimi e parametri; pannello debug; replay di sessioni di mani registrate.

### 2.4 Non-obiettivi (per MVP)
- Mobile/tablet (la camera frontale su telefono è un'estensione futura).
- VR/AR headset.
- Campagna, storia, progressione, inventario.
- Matchmaking pubblico e anti-cheat (il Duello è previsto nell'architettura, implementato in M4).
- Monetizzazione.

---

## 3. Utenti e casi d'uso

| Persona | Bisogno | Implicazioni |
|---|---|---|
| **Curioso da social** (arriva da un reel) | "Voglio provare subito quella cosa delle mani" | Link diretto, niente account, consenso camera chiaro, tutorial di 30 s |
| **Giocatore PC** | Divertimento fisico, distruzione, sperimentazione | Tastiera/mouse impeccabili, ricarica rapida (R), feedback forte |
| **Creator/streamer** | Contenuto spettacolare da riprendere | Anteprima webcam con scheletro (è parte dello spettacolo), modalità "cinematic", screenshot/clip |
| **Modder/sviluppatore** | Remixare, aggiungere incantesimi | API di contenuto documentata, hot reload, esempi |
| **Tu (sviluppatore principale)** | Cambiare tutto in seguito | Separazione netta motore ↔ contenuti ↔ stile |

**Casi d'uso principali**
1. Apro il link → scelgo "Gioca con le mani" → concedo la camera → calibrazione guidata → lancio una palla di fuoco sul castello.
2. Gioco solo con mouse e tastiera (camera negata o assente).
3. Cambio tema grafico (es. "Acquerello" ↔ "Low-poly notturno") dalle impostazioni senza ricaricare.
4. Aggiungo un incantesimo nuovo scrivendo un file in `content/spells/` e lo vedo in gioco con hot reload.
5. (M4) Sfido un amico mandando un link.

---

## 4. Esperienza di gioco

### 4.1 Core loop (Sandbox)
```
Scegli incantesimo → Mira → Carica/traccia → Rilascia → Il mondo reagisce (fisica + VFX + audio)
        ↑                                                                       │
        └──────────── Sperimenta combinazioni / riavvolgi il tempo / reset ←────┘
```

### 4.2 Modalità
| Modalità | Priorità | Descrizione |
|---|---|---|
| Sandbox | P0 | Prato + castello + cottage + cerchio di pietre + foresta, tutto distruttibile |
| Tutorial gesti | P0 | 5 passi interattivi, uno per gesto chiave |
| Galleria/Allenamento | P1 | Bersagli per affinare la mira con le mani |
| Duello | P2 (M4) | 1v1, al meglio di 3, vs IA o amico via link |

### 4.3 Metodi di input (tutti producono gli stessi **intenti**)
| Azione (intento) | Tastiera/Mouse | Gamepad | Mani |
|---|---|---|---|
| Muoversi | WASD | Stick sx | (M1: no — si gioca da fermi; opzionale: inclinazione mano sinistra) |
| Guardarsi intorno | Mouse | Stick dx | Mira tramite mano (la camera segue lentamente il cursore ai bordi) |
| Mirare | Mirino centrale | Stick dx | Punta con l'indice |
| Lanciare (tap) | Click sx | RT | Pizzico pollice-indice |
| Caricare e lanciare | Tieni click sx | Tieni RT | Pugno chiuso (carica) → mano aperta (lancia) |
| Tracciare (Cleave) | Click, trascina, rilascia | Tieni RT + stick | Punta → trascina → apri/rilascia |
| Selezionare incantesimo | 1–9 / rotella | LB/RB | Mostra N dita per 400 ms, oppure swipe |
| Annullare | Click dx | B | Mano a pugno scosso / abbassare la mano |
| Riavvolgi tempo | Tieni T | Y | Rotazione del polso in senso antiorario |
| Reset scena | R | Select | — (solo da UI, per evitare reset accidentali) |

### 4.4 Feedback (fondamentale per l'input con le mani)
Con le mani non c'è feedback tattile, quindi ogni stato del gesto deve essere **visibile e udibile**:
- **Agganciato/sganciato**: bordo dell'anteprima webcam colorato + suono soft.
- **Mira**: reticolo che segue l'indice, con scia.
- **Carica**: particelle che si accumulano sulla mano 3D, suono che sale di tono, vibrazione della camera crescente.
- **Gesto riconosciuto**: icona del gesto vicino all'anteprima per 300 ms.
- **Mano persa**: la mano 3D sfuma, scritta "Mostra la mano" dopo 1 s.

---

## 5. Requisiti funzionali

Priorità: **P0** = MVP obbligatorio · **P1** = MVP desiderato · **P2** = post-MVP.

### 5.1 Core / avvio
| ID | Requisito | Pri |
|---|---|---|
| FR-01 | Il gioco si avvia da URL statico, senza account | P0 |
| FR-02 | Rilevamento capacità all'avvio: WebGPU, WebGL2, accelerazione hardware, camera, SIMD WASM; scelta automatica del percorso migliore | P0 |
| FR-03 | Schermata iniziale con tre scelte: "Gioca con le mani", "Gioca con mouse e tastiera", "Impostazioni" | P0 |
| FR-04 | Le risorse del tracking (WASM + modello) si scaricano **solo** se si sceglie la modalità mani | P0 |
| FR-05 | Pausa automatica quando la scheda perde il focus | P0 |

### 5.2 Hand tracking
| ID | Requisito | Pri |
|---|---|---|
| FR-10 | Schermata di consenso camera che spiega: elaborazione locale, nessun frame inviato o salvato | P0 |
| FR-11 | Tracciamento fino a 2 mani, 21 punti ciascuna, inferenza in Web Worker | P0 |
| FR-12 | Anteprima webcam (attivabile/disattivabile) con scheletro sovrapposto, specchiata | P0 |
| FR-13 | Calibrazione guidata (≤ 20 s): zona di comfort, dimensione mano, mano dominante | P0 |
| FR-14 | Gesto di aggancio ("alza la mano aperta per 300 ms") per evitare attivazioni involontarie | P0 |
| FR-15 | Riconoscitori gesti MVP: mano aperta, punta, pizzico, pugno, carica→rilascio, trascina→rilascia, N dita | P0 |
| FR-16 | Mano 3D in prima persona che replica la posa reale (versione MVP: mano procedurale stilizzata) | P1 |
| FR-17 | Gesti a due mani (allontanare/avvicinare le mani) | P1 |
| FR-18 | Rotazione del polso per il riavvolgimento del tempo | P1 |
| FR-19 | Avvisi contestuali: poca luce, mano troppo vicina/lontana, mano fuori inquadratura | P0 |
| FR-20 | Registratore di sessioni landmark (solo dev) + replay come dispositivo di input | P0 (dev) |

### 5.3 Incantesimi e mondo
| ID | Requisito | Pri |
|---|---|---|
| FR-30 | Barra incantesimi in alto (icone, tasto, ricarica) | P0 |
| FR-31 | 6 incantesimi MVP: Palla di fuoco, Esplosione, Vento, Gelo, Singolarità, Crescita | P0 |
| FR-32 | 3 incantesimi avanzati: Tornado, Taglio (Cleave), Tempo (riavvolgi) | P1 |
| FR-33 | Incantesimi definiti come **dati** + primitive di effetto riusabili (§9) | P0 |
| FR-34 | Mondo generato da codice con seed: terreno, erba istanziata, alberi, castello, cottage, cerchio di pietre | P0 |
| FR-35 | Strutture distruttibili in pezzi (mattoni, travi, tegole) con cedimento strutturale | P0 |
| FR-36 | Terreno "bruciato" e rigenerabile (maschera sul terreno) | P1 |
| FR-37 | Reset completo della scena in < 1 s | P0 |

### 5.4 Personalizzazione
| ID | Requisito | Pri |
|---|---|---|
| FR-40 | Temi grafici intercambiabili a runtime (palette, cielo, post-processing, materiali) | P0 (1 tema) / P1 (2+ temi) |
| FR-41 | Rimappatura completa: tasti e associazioni gesto→intento | P1 |
| FR-42 | Impostazioni: qualità grafica, sensibilità, mano dominante, riduzione flash, scuotimento camera on/off, FOV | P0 |
| FR-43 | Impostazioni salvate in locale con schema versionato e migrazioni | P0 |

---

## 6. Requisiti non funzionali e budget

### 6.1 Performance
| Metrica | Obiettivo | Minimo accettabile |
|---|---|---|
| FPS rendering (laptop medio, qualità "Media") | 60 | 45 |
| Frequenza tracking mani | 30 Hz | 20 Hz |
| Latenza movimento mano → pixel | < 80 ms | < 120 ms |
| Tempo al menu (cache vuota, 50 Mbps) | < 5 s | < 8 s |
| Tempo al sandbox giocabile | < 8 s | < 12 s |
| Bundle iniziale (JS+WASM, gzip, senza tracking) | < 3 MB | < 5 MB |
| Pacchetto tracking (lazy) | < 12 MB | < 15 MB |
| Memoria JS heap a regime | < 400 MB | < 600 MB |
| Pezzi distruttibili nella scena | 2.000 | 1.000 |
| Corpi fisici **attivi** contemporaneamente | ≤ 600 (cap dinamico) | ≤ 300 |

### 6.2 Budget di un frame a 60 fps (16,6 ms)
| Voce | Budget |
|---|---|
| Input + intenti + gesti (main thread) | 0,5 ms |
| Logica incantesimi + VFX CPU | 1,5 ms |
| Fisica (passo fisso 60 Hz) | 4 ms |
| Sincronizzazione trasformazioni → istanze | 1,5 ms |
| Rendering (CPU submit) | 4 ms |
| UI/HUD | 0,5 ms |
| Margine | 4,6 ms |
| Inferenza mani | **0 ms sul main thread** (Worker) |

### 6.3 Latenza della pipeline mani (stima da validare nello spike M2)
| Stadio | Stima |
|---|---|
| Esposizione + acquisizione camera (30 fps) | 15–35 ms |
| Trasferimento frame al Worker (`ImageBitmap` trasferibile) | 1–3 ms |
| Inferenza Hand Landmarker (GPU delegate) | 8–25 ms |
| Filtro + feature + riconoscitori | < 1 ms |
| Attesa frame di rendering + presentazione | 8–25 ms |
| **Totale** | **~35–90 ms** |

### 6.4 Compatibilità
- **P0**: Chrome/Edge desktop ultime 2 versioni (Windows, macOS, Linux).
- **P1**: Firefox e Safari desktop recenti (con fallback WebGL2 se WebGPU non disponibile).
- Webcam: qualsiasi webcam 720p a 30 fps.

### 6.5 Privacy e sicurezza
- Elaborazione video **solo locale**; nessun frame lascia il dispositivo, nessun salvataggio. Va scritto chiaramente nella schermata di consenso (rilevante anche per il GDPR, l'utente è in UE).
- La registrazione di landmark per debug salva **solo coordinate**, mai immagini, ed esiste solo nelle build di sviluppo.
- Telemetria (se presente) solo con opt-in esplicito, anonima, senza dati biometrici.
- Header di sicurezza: CSP restrittiva; se si usa `SharedArrayBuffer`, servono `Cross-Origin-Opener-Policy: same-origin` e `Cross-Origin-Embedder-Policy: require-corp`.

### 6.6 Accessibilità e comfort
- Ogni azione fattibile senza mani (tastiera/mouse/gamepad).
- Modalità "una mano", mano dominante sinistra/destra, giocabile seduti.
- **Anti-affaticamento ("gorilla arm")**: zona di interazione calibrata vicino al busto, gesti brevi, nessun gesto che richieda il braccio teso per > 3 s, suggerimento di pausa dopo 10 minuti di uso continuo.
- Opzione **riduzione flash** (esplosioni/lampi attenuati) per fotosensibilità; scuotimento camera disattivabile; FOV regolabile.
- Testi a contrasto AA, sottotitoli per indicazioni audio.

---

## 7. Architettura

### 7.1 Principi
1. **Il motore non conosce i contenuti.** Il core sa cos'è un "incantesimo" (interfaccia), non cos'è una "palla di fuoco".
2. **Tutto è un plugin.** Hand tracking, ogni pacchetto di incantesimi, ogni tema, ogni modalità si registra con la stessa API.
3. **Dispositivi → Intenti → Gameplay.** Il gameplay consuma *intenti* (`CastIntent`, `AimIntent`…), mai eventi grezzi di mouse o landmark. Così mani, mouse, gamepad, replay e (in futuro) rete sono intercambiabili.
4. **Simulazione separata dalla presentazione.** Passo fisso per fisica e logica; rendering interpolato. Prerequisito per riavvolgimento del tempo, replay e multiplayer.
5. **Dati validati ai confini.** Ogni contenuto (incantesimo, tema, mondo, impostazioni) passa da uno schema (Zod) al caricamento: un contenuto rotto produce un errore leggibile, non un crash.
6. **Adattatori per le librerie esterne.** three.js, Rapier e MediaPipe stanno dietro interfacce nostre (`Renderer`, `PhysicsWorld`, `HandTracker`). Cambiare libreria = riscrivere un adattatore.
7. **Confini di modulo verificati in CI** (dependency-cruiser): ad esempio `content/` non può importare da `engine/render/internals`.

### 7.2 Vista a strati
```
┌──────────────────────────────────────────────────────────────────────────┐
│ CONTENT (dati + piccoli script)                                          │
│ spells/  gestures/  themes/  worlds/  modes/  audio-packs/               │
├──────────────────────────────────────────────────────────────────────────┤
│ GAMEPLAY                                                                 │
│ SpellRuntime · EffectPrimitives · ModeController (Sandbox/Duel) · Rewind │
├──────────────────────────────────────────────────────────────────────────┤
│ SISTEMI DI DOMINIO                                                       │
│ Input&Intents · Gestures · Destruction · WorldGen · VFX · Audio · UI     │
├──────────────────────────────────────────────────────────────────────────┤
│ ADATTATORI                                                               │
│ RenderAdapter(three.js WebGPU/WebGL2) · PhysicsAdapter(Rapier)           │
│ HandTrackerAdapter(MediaPipe in Worker) · AudioAdapter(WebAudio)         │
├──────────────────────────────────────────────────────────────────────────┤
│ KERNEL                                                                   │
│ GameLoop(fixed step) · EventBus tipizzato · ECS · ServiceRegistry ·      │
│ PluginManager · Config/FeatureFlags · Logger · Capabilities · Storage    │
└──────────────────────────────────────────────────────────────────────────┘
Regola: ogni strato dipende solo da quelli sotto. Il contenuto parla solo con le API pubbliche.
```

### 7.3 Stack tecnologico (con motivazioni)
| Area | Scelta | Perché | Alternativa |
|---|---|---|---|
| Linguaggio | **TypeScript strict** | Contratti tra moduli, refactoring sicuro, ottimo con agenti AI | — |
| Build/dev | **Vite** | HMR veloce, Worker e WASM nativi, build statica | — |
| Rendering | **three.js `WebGPURenderer`** (import da `three/webgpu`) + TSL | Fallback automatico a WebGL2, materiali a nodi, compute shader per particelle; ecosistema enorme; stesso stack del riferimento | Babylon.js (+ Havok) |
| Fisica | **Rapier 3D** (variante SIMD, WASM) | Il motore fisico più veloce nel browser nel 2026, deterministico, CCD, licenza permissiva | cannon-es (più semplice, più lento) |
| Hand tracking | **MediaPipe Tasks Vision — Hand Landmarker** (`@mediapipe/tasks-vision`), modalità `VIDEO` | 21 landmark in coordinate immagine **e** coordinate mondo (metri), lateralità, fino a N mani, gira in locale | TF.js handpose (meno mantenuto) |
| ECS | **bitECS** o **Miniplex** dietro la nostra interfaccia `World` | Composizione dati, performance; sostituibile | ECS fatto in casa minimale |
| Validazione | **Zod** | Schemi per contenuti e impostazioni, errori leggibili | Valibot |
| UI (HUD/menu) | **DOM sovrapposto** con Preact o Solid | Accessibilità, testi nitidi, layout facile; il canvas resta per il 3D | lit-html |
| Debug | **Tweakpane** + overlay statistiche | Taratura live di soglie gesti e parametri incantesimi | lil-gui |
| Audio | WebAudio diretto (+ piccola libreria di sintesi) | Suoni procedurali leggeri, spazializzazione | Howler.js |
| Test | **Vitest** (unit), **Playwright** (e2e con camera finta), dependency-cruiser | §13 | — |
| Rete (M4) | WebRTC DataChannel + piccolo server di signaling | P2P, bassa latenza | WebSocket con server autoritativo |

> 📌 **Bloccare le versioni** di three.js e tasks-vision: le API di `WebGPURenderer`/TSL cambiano tra release (es. `PostProcessing` rinominato `RenderPipeline` in r183). Aggiornare solo con un branch dedicato e i test visivi.

### 7.4 Struttura delle cartelle
```
manomagia/
├─ index.html
├─ vite.config.ts
├─ CLAUDE.md                      # regole per l'agente (vedi §19)
├─ src/
│  ├─ kernel/                     # NON conosce three/rapier/mediapipe
│  │  ├─ loop.ts                  # passo fisso + interpolazione
│  │  ├─ events.ts                # EventBus tipizzato
│  │  ├─ ecs.ts                   # facciata sull'ECS scelto
│  │  ├─ services.ts              # ServiceRegistry (DI leggera)
│  │  ├─ plugins.ts               # PluginManager, ordine dipendenze
│  │  ├─ capabilities.ts          # WebGPU/WebGL2/camera/SIMD/HW accel
│  │  ├─ config.ts                # feature flag + config build
│  │  ├─ storage.ts               # impostazioni versionate + migrazioni
│  │  └─ log.ts
│  ├─ adapters/
│  │  ├─ render/                  # three.js: renderer, scene, instancing, postfx
│  │  ├─ physics/                 # rapier: world, bodies, query, snapshot
│  │  ├─ handtracking/            # worker MediaPipe + protocollo messaggi
│  │  └─ audio/
│  ├─ systems/
│  │  ├─ input/                   # devices/, actionMap.ts, intents.ts
│  │  ├─ gestures/                # filters/, features.ts, recognizers/, calibration.ts, recorder.ts
│  │  ├─ destruction/             # pezzi, grafo strutturale, budget corpi
│  │  ├─ worldgen/                # noise, terrain, vegetation, builders/
│  │  ├─ vfx/                     # particelle GPU, decal, trail
│  │  ├─ rewind/                  # ring buffer di snapshot
│  │  └─ ui/                      # HUD, menu, calibrazione, toast
│  ├─ gameplay/
│  │  ├─ spells/                  # runtime, ciclo di vita, cooldown
│  │  ├─ effects/                 # primitive: projectile, explosion, forceField, slice…
│  │  └─ modes/                   # sandbox.ts, tutorial.ts, duel/ (M4)
│  └─ main.ts                     # composizione: registra i plugin e avvia
├─ content/                       # TUTTO ciò che si cambia spesso
│  ├─ spells/                     # fireball.ts, frost.ts, cleave.ts…
│  ├─ gestures/                   # point.ts, pinch.ts, fist-release.ts…
│  ├─ bindings/                   # default.kbm.ts, default.hands.ts, default.pad.ts
│  ├─ themes/                     # meadow-day.ts, watercolor.ts, night-lowpoly.ts
│  ├─ worlds/                     # meadow.ts (ricetta: seed + strutture)
│  └─ audio/                      # pacchetti suoni (procedurali + eventuali sample)
├─ tools/
│  ├─ landmark-recorder/          # pagina dev: registra/etichetta sessioni mani
│  └─ gesture-lab/                # pagina dev: visualizza feature e soglie live
├─ tests/
│  ├─ unit/
│  ├─ fixtures/landmarks/         # sessioni registrate (.json.gz) + etichette
│  ├─ e2e/                        # Playwright + video camera finta (.y4m)
│  └─ perf/
└─ .dependency-cruiser.cjs        # confini tra moduli
```

### 7.5 Kernel: interfacce chiave

```ts
// kernel/plugins.ts
export interface Plugin {
  id: string;
  dependsOn?: string[];
  /** Registra servizi, sistemi, contenuti. Niente lavoro pesante qui. */
  setup(ctx: PluginContext): void | Promise<void>;
  /** Chiamato quando il plugin viene disattivato (hot reload, cambio modalità). */
  teardown?(ctx: PluginContext): void;
}

export interface PluginContext {
  services: ServiceRegistry;
  events: EventBus<GameEvents>;
  world: World;                         // ECS
  registry: ContentRegistry;            // spells, gestures, themes, worlds, effects…
  addSystem(system: System): void;
  config: Readonly<GameConfig>;
  log: Logger;
}
```

```ts
// kernel/loop.ts — passo fisso con interpolazione
export interface System {
  id: string;
  phase: 'input' | 'intent' | 'gameplay' | 'physics' | 'post-physics' | 'presentation';
  order?: number;                       // ordine dentro la fase
  fixedUpdate?(ctx: FixedContext): void;   // 60 Hz deterministico
  update?(ctx: FrameContext): void;        // ogni frame, con alpha di interpolazione
}

// Sequenza per frame:
// 1 input.poll (tastiera/mouse/pad) + consumo ultimo risultato mani dal Worker
// 2 gestures → intenti
// 3 while (accumulator >= DT): gameplay.fixedUpdate → physics.step → destruction.fixedUpdate → rewind.record
// 4 presentation: sync trasformazioni interpolate → vfx → audio listener → render → ui (throttled 20 Hz)
```

```ts
// kernel/events.ts — bus tipizzato: niente stringhe magiche
export interface GameEvents {
  'spell.cast':       { spellId: string; casterId: EntityId; charge: number };
  'spell.impact':     { spellId: string; point: Vec3; radius: number };
  'piece.detached':   { pieceId: number; structureId: string };
  'hand.engaged':     { hand: Handedness };
  'hand.lost':        { hand: Handedness; durationMs: number };
  'gesture':          GestureEvent;
  'theme.changed':    { themeId: string };
  'scene.reset':      {};
}
```

### 7.6 Input: dispositivi, action map, intenti

Il modello è a **tre livelli**:

```
Dispositivi (grezzi)          Action Map (configurabile)         Intenti (gameplay)
─────────────────────         ──────────────────────────         ─────────────────────
Keyboard / Mouse        ─┐                                   ┌─► AimIntent   { ray, source }
Gamepad                 ─┼─► azioni astratte con stato  ─────┼─► CastIntent  { phase, charge, path? }
HandDevice (gesti)      ─┤   (pressed, value, vector)        ├─► SelectSpellIntent { index | delta }
ReplayDevice (test)     ─┤                                   ├─► MoveIntent / LookIntent
NetworkDevice (M4)      ─┘                                   └─► RewindIntent / CancelIntent
```

```ts
// systems/input/intents.ts
export type CastPhase = 'begin' | 'update' | 'release' | 'cancel';

export interface CastIntent {
  phase: CastPhase;
  /** 0..1, tempo di carica normalizzato o intensità del gesto */
  charge: number;
  aim: Ray;                       // origine + direzione in spazio mondo
  /** Per incantesimi a traccia (Cleave): punti 3D del tracciato */
  path?: Vec3[];
  source: 'kbm' | 'pad' | 'hands' | 'replay' | 'net';
}

export interface InputDevice {
  id: string;
  kind: 'kbm' | 'pad' | 'hands' | 'replay' | 'net';
  init(): Promise<void>;
  poll(nowMs: number): void;      // aggiorna lo stato delle azioni
  dispose(): void;
}
```

**Perché conta**: un incantesimo come Cleave riceve sempre `CastIntent{phase:'begin'} → 'update' con path → 'release'`, sia che il giocatore trascini il mouse, sia che punti e trascini il dito. Si scrive una volta, funziona ovunque, si testa con il replay.

---

## 8. Hand tracking: progettazione dettagliata

### 8.1 Pipeline
```
 ┌─────────── MAIN THREAD ───────────┐        ┌──────────── WEB WORKER ────────────┐
 │ <video> getUserMedia 640×480@30   │        │ HandLandmarker (VIDEO mode,        │
 │ requestVideoFrameCallback         │──────► │  numHands=2, GPU delegate→CPU)     │
 │  → createImageBitmap (transfer)   │ frame  │ detectForVideo(bitmap, ts)         │
 │                                   │        │ → landmarks(img) + worldLandmarks  │
 │                                   │ ◄───── │   + handedness + score             │
 │ HandFrame (Float32Array transfer) │ result │ (back-pressure: max 1 frame in volo)│
 └───────────────┬───────────────────┘        └────────────────────────────────────┘
                 ▼
  1. Normalizzazione: specchio X, coordinate nello "spazio di interazione" calibrato
  2. Associazione mani tra frame (ID stabile, non fidarsi solo della lateralità)
  3. Filtro One Euro per landmark (jitter basso da fermi, poco ritardo in movimento)
  4. Estrazione feature (§8.3)
  5. Riconoscitori di gesti (statici + temporali, con isteresi)  → GestureEvent
  6. HandDevice → Action Map → Intenti
  7. Pose della mano 3D in prima persona (retarget)
```

**Regole di robustezza della pipeline**
- **Back-pressure**: mai più di un frame in elaborazione nel Worker; se arriva un frame nuovo mentre il Worker è occupato, si scarta il vecchio. Mai code che crescono → la latenza resta costante.
- **Timestamp monotoni** a `detectForVideo` (requisito della modalità VIDEO).
- **Degradazione adattiva**: se l'inferenza supera 40 ms per 2 s → risoluzione da 640×480 a 480×360 → `numHands=1` → avviso "prestazioni camera basse".
- **Watchdog del Worker**: nessuna risposta per 2 s → terminate + ricrea (max 3 volte, poi fallback a mouse con messaggio).
- **GPU delegate nel Worker**: da verificare nello spike M2 per ogni browser; fallback automatico al CPU delegate.
- **Lateralità**: verificare la convenzione di MediaPipe rispetto all'immagine specchiata nello spike; noi assegniamo comunque un ID stabile per mano tramite continuità spaziale.

### 8.2 Calibrazione (≤ 20 s, rifacibile dalle impostazioni)
1. **Mano aperta al centro** (2 s) → dimensione di riferimento della mano (distanza polso → MCP del medio in px normalizzati), usata per stimare la profondità relativa (spinta/tiro).
2. **Tocca i 4 angoli** con l'indice (4 × 1 s) → "scatola di interazione" comoda, mappata su tutto lo schermo. L'utente non deve stendere il braccio per arrivare ai bordi.
3. **Pizzico ×3** → soglia personale del pizzico.
4. **Pugno ×2** → soglia personale della chiusura.
5. Risultato salvato come profilo (`calibration.v1`), invalidato se cambia la camera.

### 8.3 Feature calcolate per mano (per frame)
| Feature | Calcolo (indici MediaPipe in appendice) | Uso |
|---|---|---|
| `pinch` 0..1 | dist(4, 8) / dimensioneMano, mappata con soglie calibrate | click, conferma |
| `curl[5]` 0..1 | angoli tra segmenti di ogni dito (MCP-PIP-DIP-TIP) da worldLandmarks | pugno, N dita, posa 3D |
| `extended[5]` | curl < soglia, con isteresi | punta, N dita, mano aperta |
| `palmCenter` | media di 0, 5, 9, 13, 17 | posizione mano |
| `palmNormal` | prodotto vettoriale (5−0) × (17−0), corretto per lateralità | orientamento, "palmo verso la camera" |
| `indexRay` | direzione 5→8 + posizione punta 8 | mira |
| `cursor` | punta 8 mappata nella scatola calibrata → coordinate schermo [0..1]² | mira (più stabile del raggio 3D) |
| `depth` | dimensioneMano / dimensioneRiferimento | spinta/tiro |
| `velocity`, `accel` | differenze finite su palmCenter filtrato | swipe, lancio, scuotimento |
| `wristRoll` | angolo della linea 5→17 attorno all'asse polso→medio | rotazione polso (tempo) |
| `confidence` | score MediaPipe × stabilità temporale | gating di tutti i gesti |

> **Scelta di design per la mira**: per l'MVP mappiamo il **cursore 2D** (punta dell'indice nella scatola calibrata) a un raggio dalla camera di gioco. È molto più stabile e intuitivo che usare la direzione 3D del dito, che con una sola webcam è rumorosa. La direzione 3D resta disponibile come feature.

### 8.4 Riconoscitori di gesti
Due famiglie, entrambe **dati + piccola logica**, registrate come contenuto:

**A. Pose statiche** (condizioni sulle feature, con isteresi e durata minima)
```ts
// content/gestures/point.ts
export default defineStaticGesture({
  id: 'point',
  when: f => f.extended.index && !f.extended.middle && !f.extended.ring && !f.extended.pinky,
  // isteresi: per entrare servono 120 ms stabili; per uscire 80 ms di condizione falsa
  enterAfterMs: 120,
  exitAfterMs: 80,
  minConfidence: 0.6,
});
```

**B. Gesti temporali** (macchine a stati)
```ts
// content/gestures/drag-release.ts — come il Cleave del riferimento:
// "Point to bring out the cut" → "Drag, and let go to cut"
export default defineTemporalGesture({
  id: 'drag-release',
  states: {
    idle:     { on: { 'pose:point': 'armed' } },
    armed:    { onEnter: emit('begin'),
                on: { 'motion:moved>0.03': 'dragging', 'pose:!point': 'cancel' },
                timeoutMs: 1500, onTimeout: 'cancel' },
    dragging: { onFrame: emit('update', f => ({ path: f.trail })),
                on: { 'pose:open': 'release', 'pose:pinch': 'release', 'hand:lost>250ms': 'cancel' } },
    release:  { onEnter: emit('release'), next: 'idle' },
    cancel:   { onEnter: emit('cancel'),  next: 'idle' },
  },
});
```

**Vocabolario gesti MVP**
| Gesto | Definizione | Intento predefinito |
|---|---|---|
| Aggancio | Mano aperta, palmo verso la camera, 300 ms | Attiva il controllo con le mani |
| Sgancio | Mano abbassata fuori scatola > 800 ms | Disattiva (anti "Midas touch") |
| Punta | Solo indice esteso | Mira |
| Pizzico | `pinch` > soglia calibrata (isteresi 0,15) | Lancio istantaneo |
| Carica→Rilascio | Pugno ≥ 150 ms (carica cresce col tempo) → apertura rapida | Lancio caricato (palla di fuoco, esplosione) |
| Trascina→Rilascia | Punta → movimento → apri/pizzica | Incantesimi a traccia (Cleave) |
| N dita | 1–5 dita estese stabili 400 ms, mano non dominante (o dominante in modalità selezione) | Seleziona incantesimo N |
| Spinta | `depth` aumenta > 15% in < 250 ms con palmo aperto | Vento / onda d'urto |
| Due mani che si allontanano | Distanza tra palmi aumenta | Scala Singolarità / Tornado |
| Rotazione polso | `wristRoll` antiorario > 60° tenuto | Riavvolgi tempo |

**Regole anti-falsi-positivi**
- Ogni gesto ha **soglia di entrata ≠ soglia di uscita** (isteresi) e **durata minima**.
- **Gating per confidenza**: sotto 0,5 nessun gesto nuovo parte; quelli in corso hanno 250 ms di tolleranza prima di annullarsi.
- **Priorità e mutua esclusione** tra gesti in conflitto (es. pugno vs. N=0 dita).
- **Cooldown** per gesto (es. pizzico: 150 ms) contro i doppi trigger.

### 8.5 Mano 3D in prima persona
- **MVP (P1)**: mano procedurale stilizzata (capsule e sfere su uno scheletro a 21 giunti) guidata direttamente da `worldLandmarks` → nessun problema di retargeting, look coerente col "tutto in codice".
- **Evoluzione (P2)**: mano glTF riggata; rotazioni delle ossa calcolate da vettori tra landmark (quaternione che allinea l'osso al segmento), con smorzamento e limiti articolari. È la parte che altri sviluppatori indicano come la più dura: va trattata come modulo isolato (`HandPoseRetargeter`) con test su fixture.
- La mano 3D si posiziona nello spazio camera vicino al bordo dello schermo, con offset fisso + spostamento attenuato secondo `cursor` (non 1:1, per stabilità).

### 8.6 Strumenti dev per le mani (sono P0: senza questi non si itera)
- **Landmark Recorder**: registra sessioni (solo coordinate + timestamp) e permette di etichettare intervalli ("qui c'è un pizzico").
- **Replay Device**: riproduce una sessione come se fosse la camera → si gioca e si fa debug senza alzare il braccio.
- **Gesture Lab**: grafici live delle feature, soglie modificabili con Tweakpane, stato delle macchine a stati.

---

## 9. Sistema incantesimi

### 9.1 Modello
Un incantesimo = **definizione dichiarativa** (dati validati da Zod) + **composizione di primitive di effetto** già esistenti. Il codice nuovo serve solo se serve una primitiva nuova.

```ts
// content/spells/fireball.ts
export default defineSpell({
  id: 'fireball',
  name: { it: 'Palla di fuoco', en: 'Fireball' },
  icon: 'fire',                          // icona generata da codice (SVG/shader), nessun asset
  slot: 1,
  cooldownS: 0.6,
  cast: { mode: 'charge', minCharge: 0.15, maxChargeS: 1.2, cancelable: true },
  aim:  { kind: 'ray', maxDistance: 120 },
  effects: [
    { type: 'projectile', speed: 32, gravity: 0.15, radius: 0.35,
      vfx: 'fire-trail', sfx: 'whoosh',
      onImpact: [
        { type: 'explosion', radius: c => 2.5 + 4 * c.charge, impulse: c => 25 + 60 * c.charge, fracture: true },
        { type: 'scorch',    radius: c => 3 + 3 * c.charge },
        { type: 'ignite',    radius: 3, durationS: 4 },
        { type: 'cameraShake', strength: c => 0.2 + 0.5 * c.charge },
        { type: 'vfx', id: 'fire-burst' }, { type: 'sfx', id: 'boom-medium' },
      ] },
  ],
});
```

### 9.2 Ciclo di vita
```
Idle ──begin──► Charging/Aiming ──release──► Casting ──► Active(effetti in corso) ──► Cooldown ──► Idle
                      │ cancel                                                          ▲
                      └──────────────────────────────────────────────────────────────────┘
```
- Il runtime gestisce stati, cooldown, carica, cancellazione, mira — **una volta per tutti**.
- Ogni effetto attivo è un'entità ECS (`EffectInstance`) con durata: muore da sola, è serializzabile (per riavvolgimento e rete).

### 9.3 Primitive di effetto (registry estendibile)
| Primitiva | Parametri principali | Usata da |
|---|---|---|
| `projectile` | velocità, gravità, raggio, onImpact[] | Palla di fuoco, Gelo |
| `explosion` | raggio, impulso, falloff, fracture | Palla di fuoco, Esplosione |
| `forceField` | forma (sfera/cilindro/cono), tipo (radiale, vortice, direzionale, attrattore), intensità, durata | Vento, Tornado, Singolarità, Raccogli |
| `slice` | piano/tracciato, profondità, slow-mo | Taglio (Cleave) |
| `freeze` | raggio, durata → corpi resi fissi + materiale ghiaccio | Gelo |
| `timeScale` | fattore, durata, easing | Cleave, Tempo |
| `rewind` | secondi massimi, velocità | Tempo |
| `scorch` / `regrow` | raggio, intensità → maschera del terreno | Fuoco, Crescita |
| `spawnVegetation` | densità, specie, raggio | Crescita |
| `ignite` | propagazione fuoco sui pezzi "infiammabili" | Fuoco |
| `vfx`, `sfx`, `cameraShake`, `light` | id + parametri | tutti |

```ts
// gameplay/effects/registry.ts
export interface EffectPrimitive<P> {
  type: string;
  schema: z.ZodType<P>;
  spawn(params: P, ctx: EffectContext): EffectHandle;   // crea entità/forze/vfx
}
registerEffect(explosionPrimitive);
registerEffect(forceFieldPrimitive);
// … un modder aggiunge 'chainLightning' registrando una primitiva nuova
```

### 9.4 Set MVP (corrisponde alle aspettative create dal riferimento)
| # | Incantesimo | Lancio | Primitive |
|---|---|---|---|
| 1 | Palla di fuoco | carica→rilascio | projectile → explosion + scorch + ignite |
| 2 | Esplosione a terra | pizzico | explosion (trappola a contatto) |
| 3 | Vento | spinta | forceField(cono, direzionale) |
| 4 | Gelo | carica→rilascio | projectile → freeze |
| 5 | Crescita | tieni pizzico | regrow + spawnVegetation |
| 6 | Singolarità | due mani / tieni | forceField(attrattore) → explosion finale |
| 7 | Tornado (P1) | punta + tieni | forceField(vortice, mobile) + vfx |
| 8 | Taglio (P1) | trascina→rilascia | timeScale + slice |
| 9 | Tempo (P1) | rotazione polso | rewind |

---

## 10. Fisica e distruzione

### 10.1 Modello dei pezzi
- Ogni struttura (castello, cottage, torre, cerchio di pietre) è generata da un **builder** che produce una lista di `PieceDescriptor` (forma, dimensioni, materiale, trasformazione, massa, infiammabilità) **più un grafo di supporto** (chi poggia su chi).
- Rendering: **un `InstancedMesh`/`BatchedMesh` per tipo di pezzo** (mattone, trave, tegola, pietra) → poche draw call anche con migliaia di pezzi.
- Fisica: i pezzi nascono **dormienti** (non costano quasi nulla). Un pezzo si "sveglia" quando riceve un impulso sopra soglia **o** perde il supporto nel grafo.

### 10.2 Cedimento strutturale (economico e credibile)
- Quando un pezzo si stacca: BFS sul grafo di supporto dai pezzi a terra; i pezzi non più collegati al terreno diventano dinamici (con piccolo ritardo casuale 0–80 ms per un crollo naturale).
- Nessuna simulazione FEM: basta il grafo + soglie di impulso per materiale.

### 10.3 Budget dei corpi attivi (la chiave della performance)
- **Cap dinamico** di corpi dinamici attivi (preset per qualità: 300 / 600 / 1.000). Oltre il cap, i detriti più vecchi o più lontani vengono:
  1. rimessi a dormire se fermi, oppure
  2. "cotti" in statici (diventano parte dello scenario), oppure
  3. sfumati e rimossi (detriti piccoli).
- **Collider semplici** (box/capsule), mai mesh collider per i pezzi.
- **CCD** solo per i proiettili.
- Detriti "cosmetici" (scintille, schegge) come **particelle GPU**, non corpi fisici.
- Fisica a **passo fisso 60 Hz**; con frame lenti massimo 3 sotto-passi per frame (evita la spirale della morte), poi si rallenta il tempo di gioco.

### 10.4 Taglio (Cleave)
- MVP: taglio di **pezzi semplici** (box/prismi) con piano → due convessi nuovi (geometria e collider calcolati), limitato a N pezzi per taglio (es. 40) per stare nel frame.
- Oggetti complessi: pre-frattura (Voronoi) al momento della generazione; il taglio attiva i frammenti dal lato del piano. Libreria da valutare: `@dgreenheck/three-pinata` (frattura/taglio mesh per three.js).

### 10.5 Riavvolgimento del tempo
- Ring buffer di snapshot dei **soli corpi attivi** a 30 Hz per 10 s.
- Stima memoria: 1.000 corpi × 7 float (posizione + quaternione) × 4 byte ≈ 28 KB per snapshot × 300 snapshot ≈ **8,4 MB**. Accettabile.
- Durante il riavvolgimento la fisica è sospesa e i corpi sono cinematici; al rilascio si riattiva la simulazione con velocità azzerate (o ricalcolate dagli ultimi 2 snapshot).
- Gli stessi snapshot servono per il **replay** e per la **riconciliazione di rete** (M4).

### 10.6 Interfaccia adattatore (per poter cambiare motore)
```ts
export interface PhysicsWorld {
  step(dt: number): void;
  createBody(desc: BodyDesc): BodyHandle;
  removeBody(h: BodyHandle): void;
  applyImpulse(h: BodyHandle, impulse: Vec3, point?: Vec3): void;
  queryRadius(center: Vec3, r: number, out: BodyHandle[]): number;
  raycast(ray: Ray, maxDist: number): RayHit | null;
  setBodyType(h: BodyHandle, t: 'dynamic' | 'fixed' | 'kinematic'): void;
  readTransforms(out: Float32Array, handles: Uint32Array): void;  // batch, zero allocazioni
  snapshot(): PhysicsSnapshot; restore(s: PhysicsSnapshot): void;
}
```
> Predisposizione: l'interfaccia è pensata per poter spostare Rapier in un Worker (trasformazioni via `SharedArrayBuffer`) se il main thread diventa il collo di bottiglia. Non farlo nell'MVP senza misure.

---

## 11. Mondo procedurale e sistema di temi

È qui che si realizza "**cambiare tutto, grafica compresa**".

### 11.1 Separazione: *cosa c'è* vs *come appare*
- **Ricetta del mondo** (`content/worlds/meadow.ts`) = *cosa c'è e dove*: seed, dimensioni del terreno, parametri del rumore, strutture e posizioni, densità vegetazione.
- **Tema** (`content/themes/*.ts`) = *come appare e suona*: palette, cielo, luce, nebbia, materiali per categoria, post-processing, stile dei VFX, pacchetto audio.
- Lo stesso mondo con un tema diverso = un gioco visivamente diverso. Cambio tema **a runtime** senza ricaricare (i materiali TSL leggono uniform del tema).

```ts
// content/themes/watercolor.ts
export default defineTheme({
  id: 'watercolor',
  palette: { grass: '#8fbf6a', stone: '#b7ad9e', roof: '#b5523b', sky: ['#cfe3f2', '#f6e7d3'] },
  lighting: { sun: { dir: [0.4, 0.8, 0.3], intensity: 2.2, color: '#fff4e0' }, ambient: 0.45, fog: { color: '#e9e4da', near: 40, far: 220 } },
  materials: {
    terrain:   { model: 'toon', bands: 3, noiseScale: 0.08, paperGrain: 0.35 },
    stone:     { model: 'toon', edgeDarken: 0.4 },
    foliage:   { model: 'wind-sway', swayStrength: 0.3 },
  },
  postfx: [
    { type: 'outline', thickness: 1.2, color: '#3b3226' },
    { type: 'kuwahara', radius: 4 },     // pennellata
    { type: 'colorGrade', saturation: 0.9, warmth: 0.1 },
    { type: 'bloom', strength: 0.4, threshold: 0.85 },
  ],
  vfxStyle: { particleShape: 'blob', fireRamp: ['#fff2b0', '#ff9a3c', '#c2382b'] },
  audioPack: 'soft-acoustic',
});
```

### 11.2 Generatori (tutti deterministici dal seed)
| Generatore | Tecnica |
|---|---|
| Terreno | heightfield da rumore (fBm/simplex) + appiattimento attorno alle strutture; collider heightfield in Rapier |
| Erba e fiori | istanze GPU (decine di migliaia) con vento nello shader; maschera "bruciato/ricresciuto" in una texture generata a runtime |
| Alberi | L-system leggero o primitive composte (tronco cilindro + chiome icosfere deformate), istanziati |
| Castello/torre | builder parametrico: piante, mura a corsi di mattoni sfalsati, merli, porta |
| Cottage | muri a mattoni, travi, tetto a tegole, finestre (pezzi separati → crollo credibile) |
| Cerchio di pietre | N monoliti + architravi con supporto nel grafo |
| Cielo | shader procedurale (gradiente + nuvole a rumore) |

### 11.3 Regole per i builder
- Input: parametri + seed → Output: `PieceDescriptor[]` + grafo. **Nessun riferimento a three.js o Rapier**: i builder sono puri e testabili.
- Ogni builder dichiara un budget di pezzi; il loader rifiuta mondi che superano il budget totale del preset di qualità.

---

## 12. Rendering, VFX, audio, UI

### 12.1 Rendering
- `WebGPURenderer` con fallback automatico a WebGL2; percorso di qualità scelto da `capabilities.ts`.
- Preset qualità (Bassa/Media/Alta/Ultra) che regolano: risoluzione di rendering (dynamic resolution), ombre, densità erba, cap corpi attivi, post-processing, particelle massime.
- **Dynamic resolution**: se il frame time medio supera 18 ms per 1 s, scala la risoluzione interna fino al 70%.
- Gestione **context lost**: ricrea renderer e risorse senza perdere lo stato di gioco.
- Rilevamento accelerazione hardware disattivata (renderer software) → schermata che spiega come attivarla (come fa il riferimento), con opzione "prova comunque" a qualità minima.

### 12.2 VFX
- Sistema particelle su GPU (compute shader TSL su WebGPU; fallback CPU con istanze su WebGL2).
- Effetti definiti come dati (emettitori, curve, gradienti) e referenziati per id dagli incantesimi → il tema può ridefinirne lo stile.
- Slow-motion e desaturazione (usati dal Taglio) come effetti di post-processing pilotati da `timeScale`.

### 12.3 Audio
- WebAudio, spazializzato (PannerNode) per impatti ed esplosioni.
- Suoni procedurali (rumore filtrato per vento/fuoco, sintesi per magie) + pacchetti sample opzionali per tema.
- Limite voci simultanee + priorità (evitare 300 suoni di mattoni che cadono: aggregazione per area e tempo).

### 12.4 UI/HUD
- DOM sovrapposto: barra incantesimi in alto, anteprima webcam in basso a sinistra (come il riferimento), suggerimenti contestuali vicino all'anteprima, mirino.
- **Suggerimenti di gesto** contestuali per incantesimo ("Punta per far apparire la lama", "Trascina e lascia per tagliare").
- Localizzazione: italiano e inglese dal primo giorno (stringhe in file, niente testo nel codice).
- Schermate: Avvio → Consenso camera → Calibrazione → Tutorial → Gioco; Impostazioni; Errore/fallback.

---

## 13. Robustezza

### 13.1 Matrice dei fallimenti
| Situazione | Comportamento |
|---|---|
| Camera negata | Messaggio chiaro + "Gioca con mouse e tastiera" + istruzioni per riabilitare |
| Nessuna camera | Opzione mani nascosta/disabilitata con spiegazione |
| Camera occupata da altra app | Messaggio specifico + "Riprova" |
| Camera scollegata durante il gioco | Pausa, toast, passaggio automatico a mouse dopo 5 s |
| Poca luce (luminanza media bassa) | Suggerimento "Aumenta la luce" non bloccante |
| Mano non vista per > 1 s | Mano 3D sfuma + suggerimento; incantesimi in corso annullati dopo 250 ms |
| Worker tracking crasha | Riavvio automatico (max 3), poi fallback |
| Inferenza troppo lenta | Degradazione adattiva (§8.1) |
| WebGPU assente | WebGL2 automatico |
| Accelerazione HW disattiva | Schermata informativa |
| WebGL context lost | Ricostruzione risorse |
| Contenuto non valido (schema Zod) | In dev: overlay con errore preciso; in prod: contenuto escluso + log, il gioco parte |
| Frame molto lenti | Max 3 sotto-passi fisici, poi rallentamento + riduzione qualità |
| Scheda in background | Pausa loop, rilascio camera opzionale dopo 60 s |

### 13.2 Strategia di test
| Livello | Cosa | Strumento |
|---|---|---|
| Unit | matematica feature, filtri, macchine a stati dei gesti, builder (pezzi + grafo), schemi contenuti, migrazioni impostazioni | Vitest |
| **Gesti su fixture** | Sessioni registrate ed etichettate → si verifica che i riconoscitori emettano gli eventi attesi; si misurano **precisione/richiamo** per gesto; la CI fallisce se scendono sotto soglia | Vitest + `tests/fixtures/landmarks` |
| Integrazione | replay di una sessione → `CastIntent` → incantesimo lanciato → evento `spell.impact` | Vitest (headless, senza render) |
| E2E | avvio, menu, consenso, gioco con camera finta | Playwright con Chrome `--use-fake-ui-for-media-stream --use-fake-device-for-media-stream --use-file-for-fake-video-capture=hand.y4m` |
| Visivo | screenshot di scene fisse per tema (seed fisso) | Playwright snapshot (su macchina con GPU) |
| Performance | scena benchmark standard (es. "esplosione sul castello"), frame time p50/p95 | script perf + soglie |
| Architettura | confini tra moduli | dependency-cruiser in CI |

**Dataset di gesti**: almeno 5 persone diverse, 3 condizioni di luce, 2 webcam, mani destra e sinistra. Questo dataset è un asset del progetto quanto il codice.

### 13.3 Osservabilità
- Overlay statistiche (FPS, frame time, ms fisica, corpi attivi, draw call, Hz tracking, latenza stimata, confidenza mani).
- Logger con livelli e categorie; in dev buffer circolare esportabile ("copia log diagnostici").
- Telemetria opzionale (opt-in): solo metriche aggregate (FPS, Hz tracking, tasso di gesti annullati) — utile per tarare le soglie nel mondo reale.

### 13.4 Qualità del codice
- TypeScript `strict`, `noUncheckedIndexedAccess`.
- Zero allocazioni nei loop caldi (vettori riusati, `Float32Array` per batch).
- ESLint + Prettier; commit piccoli; ogni PR con test o motivazione.

---

## 14. Scalabilità ed estendibilità

### 14.1 "Come aggiungo…" (la promessa dello scheletro)
| Voglio aggiungere | File da creare | Codice core da toccare |
|---|---|---|
| Un incantesimo con primitive esistenti | `content/spells/x.ts` | **Nessuno** |
| Una primitiva di effetto nuova | `src/gameplay/effects/x.ts` + registrazione | Nessuno (solo registry) |
| Un gesto | `content/gestures/x.ts` | Nessuno |
| Cambiare quale gesto lancia cosa | `content/bindings/default.hands.ts` (o UI rimappatura) | Nessuno |
| Un tema grafico | `content/themes/x.ts` | Nessuno |
| Un mondo/mappa | `content/worlds/x.ts` (+ builder nuovo se serve) | Nessuno |
| Una struttura nuova (es. ponte) | `src/systems/worldgen/builders/bridge.ts` | Nessuno (registry builder) |
| Una modalità (es. Orda) | `src/gameplay/modes/horde.ts` come plugin | Nessuno |
| Cambiare libreria di rendering/fisica/tracking | nuovo adattatore | Solo `adapters/` |

### 14.2 Hot reload
- Vite HMR su `content/**`: il registry sostituisce la definizione, gli incantesimi in corso finiscono con la vecchia versione, i nuovi usano la nuova. Stessa cosa per temi (si riapplicano gli uniform) e soglie dei gesti.

### 14.3 Modding (P2)
- I pacchetti di contenuto sono moduli ES con un manifest (`id`, versione, compatibilità API).
- API pubblica versionata (`@manomagia/sdk`): `defineSpell`, `defineGesture`, `defineTheme`, `defineWorld`, `registerEffect`.
- Contenuti esterni caricati solo da URL consentiti; nessun accesso a camera o rete dall'API mod.

---

## 15. Multiplayer (Duello) — predisposizione

Non è nell'MVP, ma l'architettura lo rende possibile senza riscrivere:
- **Gli intenti sono la valuta di rete**: si inviano `CastIntent` compatti (pochi byte), non landmark né video.
- **Stato di gioco rilevante** (salute, posizioni dei maghi, proiettili, scudi, round) è autoritativo sull'host (o su un server leggero) e sincronizzato.
- **Detriti e distruzione sono cosmetici e locali**: ogni client simula i propri crolli; non si sincronizzano migliaia di corpi. Le strutture rilevanti per il gameplay (es. muro di pietra che blocca colpi) sono poche e sincronizzate.
- Trasporto: WebRTC DataChannel (P2P via link, come "Gioca con un amico" del riferimento) + server di signaling minimo; fallback TURN.
- Latenza: predizione locale degli intenti del giocatore + correzione dall'host; la latenza aggiuntiva delle mani (§6.3) va considerata nel bilanciamento (finestre di parata più larghe per chi usa le mani, o matchmaking separato per tipo di input).
- Kit Duello di riferimento: fulmine (tap), fuoco (tieni), scudo, muro di pietra, mina a terra, gelo, scatto.

---

## 16. Roadmap e criteri di accettazione

Stime per **1 sviluppatore + Claude** (Claude Code con Fable 5.2 o Opus), part-time intenso.

### M0 — Scheletro (3–5 giorni)
- Kernel: loop a passo fisso, EventBus, ECS, plugin manager, capabilities, storage, logger.
- Adattatori vuoti ma funzionanti: render (cubo + luce), fisica (cubo che cade), input tastiera/mouse → intenti.
- Registry contenuti con schemi Zod; 1 incantesimo "test" (impulso radiale) definito come contenuto.
- Overlay statistiche, Tweakpane, dependency-cruiser, Vitest, Playwright smoke test, deploy statico.

**Fatto quando**: clic → `CastIntent` → incantesimo da file di contenuto → cubi che volano; modificare il file di contenuto aggiorna il gioco con HMR; CI verde.

### M1 — Sandbox con tastiera e mouse (1–1,5 settimane)
- Terreno, cielo, erba istanziata, alberi, 1 struttura (cottage) con pezzi + grafo di supporto.
- 6 incantesimi MVP con le primitive; barra incantesimi; reset.
- Budget corpi attivi; preset qualità; 1 tema completo.

**Fatto quando**: 60 fps su laptop medio con cottage distrutto; tutti e 6 gli incantesimi giocabili; nessun crash in 15 minuti di gioco.

### M2 — Mani (1,5–2 settimane)
- Spike tecnico (giorni 1–2): MediaPipe nel Worker, GPU delegate, latenza reale misurata, convenzione specchio/lateralità.
- Pipeline completa (§8), calibrazione, vocabolario gesti MVP, anteprima con scheletro, suggerimenti.
- Recorder + Replay + Gesture Lab; primo dataset (≥ 3 persone).

**Fatto quando**: un tester nuovo lancia una palla di fuoco con le mani in < 60 s; precisione ≥ 95% e < 1 falso positivo/min sul dataset; latenza mano→pixel misurata < 100 ms.

### M3 — Contenuti e rifinitura (1–2 settimane)
- Tornado, Taglio, Tempo; castello, torre, cerchio di pietre; mano 3D procedurale.
- Secondo tema (dimostra il cambio a runtime); audio completo; tutorial; IT/EN; accessibilità.

**Fatto quando**: tutti i requisiti P0+P1 soddisfatti; tempo al sandbox < 8 s; test visivi per 2 temi.

### M4 — Duello (2–3 settimane)
- Modalità come plugin, IA di allenamento, P2P via link.

### M5 — Apertura (continuo)
- SDK pubblico per i mod, documentazione, pubblicazione (patch.gg, itch.io o dominio proprio).

---

## 17. Rischi e mitigazioni

| Rischio | Prob. | Impatto | Mitigazione |
|---|---|---|---|
| Gesti instabili → frustrazione | Alta | Alto | Isteresi, calibrazione, gesti pochi e distinti, dataset + test, feedback visivo continuo, mouse sempre disponibile |
| Latenza percepita delle mani | Media | Alto | Worker + back-pressure, VFX "anticipati" all'inizio del gesto, incantesimi tolleranti al ritardo |
| Affaticamento del braccio | Alta | Medio | Scatola di interazione vicino al busto, gesti brevi, suggerimenti di pausa |
| Performance con molti pezzi | Media | Alto | Budget corpi attivi, istanze, dormienti, detriti cosmetici GPU, preset |
| Instabilità API three.js WebGPU/TSL | Media | Medio | Versioni bloccate, adattatore, test visivi prima di aggiornare |
| GPU delegate non disponibile nel Worker su alcuni browser | Media | Medio | Fallback CPU, risoluzione ridotta, spike all'inizio di M2 |
| Luce e webcam scarse degli utenti | Alta | Medio | Rilevamento luce, guida visiva, soglie adattive |
| Codice generato dall'AI che erode l'architettura | Media | Alto | CLAUDE.md con regole, dependency-cruiser in CI, review dei confini, task piccoli |
| Problemi di licenza nel riuso di asset/codice | Bassa | Alto | Solo codice e asset con licenza verificata; file `CREDITS.md` |
| Privacy (camera) percepita come rischio | Media | Medio | Consenso chiaro, elaborazione locale dichiarata, nessun upload, indicatore attivo |

---

## 18. Metriche di successo

| Metrica | Obiettivo MVP |
|---|---|
| Tempo al primo incantesimo con le mani | mediana < 60 s |
| Sessioni che attivano la modalità mani | > 50% |
| Sessioni mani che restano in modalità mani > 2 min | > 60% |
| Tasso di gesti annullati/falliti | < 10% |
| FPS p50 / p5 (laptop medio) | 60 / 45 |
| Crash per 100 sessioni | < 1 |
| Durata media sessione | > 6 min |
| Remix/mod pubblicati (se aperto) | > 10 nel primo mese |

---

## 19. Sviluppare con Claude

### 19.1 Principi
1. **Prima lo scheletro, poi i contenuti.** Il primo giorno non si fanno incantesimi belli: si fa il kernel con i test. Il riferimento è stato fatto in un giorno; il nostro scheletro serve proprio a fare *il secondo mese* veloce quanto il primo giorno.
2. **Un modulo per sessione**, con interfaccia già definita in questo PRD.
3. **Ogni task chiude con**: test verdi, nessuna violazione dei confini, nota in `CHANGELOG.md`.
4. **Spike prima delle cose rischiose** (tracking nel Worker, taglio mesh): prototipo usa-e-getta in `spikes/`, poi implementazione pulita.

### 19.2 `CLAUDE.md` iniziale (da mettere nella root)
```md
# Manomagia — regole per l'agente
- Leggi PRD_Manomagia.md prima di ogni task. Le interfacce in §7–§10 sono contratti.
- TypeScript strict. Niente `any`. Niente allocazioni nei loop per-frame.
- Il kernel (src/kernel) NON importa three, rapier, mediapipe.
- I contenuti (content/**) usano solo l'SDK pubblico (define*, registerEffect).
- Gameplay consuma solo Intenti, mai eventi di dispositivo o landmark.
- Ogni nuovo modulo: test Vitest. Ogni nuovo gesto: test su fixture.
- Prima di dire "fatto": `pnpm typecheck && pnpm test && pnpm depcheck` verdi.
- Versioni di three e @mediapipe/tasks-vision bloccate: non aggiornarle.
- Stringhe UI solo in src/systems/ui/i18n/*.json (it, en).
```

### 19.3 Sequenza di prompt consigliata
1. *"Leggi il PRD. Crea lo scheletro di M0: struttura cartelle §7.4, kernel §7.5, adattatori minimi, CI. Niente gameplay oltre all'incantesimo di test."*
2. *"Implementa il sistema Input→Intenti (§7.6) con dispositivo tastiera/mouse e ReplayDevice. Test inclusi."*
3. *"Implementa il runtime incantesimi (§9.1–9.3) e le primitive explosion, projectile, forceField. Converti l'incantesimo di test."*
4. *"Implementa worldgen: terreno, erba istanziata, builder cottage con grafo di supporto (§10.1–10.3, §11)."*
5. *"Spike M2: MediaPipe Hand Landmarker in Worker con back-pressure; misura latenza e Hz; scrivi i risultati in spikes/handtracking/REPORT.md."*
6. *"Implementa la pipeline mani §8 completa, partendo da filtro One Euro e feature, poi riconoscitori statici, poi temporali."* — e così via, una sezione alla volta.

---

## 20. Domande aperte

1. Nome definitivo e identità visiva del gioco.
2. Tema grafico di lancio: "prato pittorico diurno" (vicino al riferimento) o qualcosa di più distintivo (acquerello, notturno low-poly, cel-shading anime)?
3. Movimento con le mani: lo vogliamo (es. mano sinistra come joystick) o si gioca da fermi + tastiera per muoversi?
4. Selezione incantesimo con le mani: "N dita" sulla mano non dominante o ruota radiale con pizzico?
5. Mano 3D: procedurale stilizzata (coerente con "tutto in codice") o glTF riggata (più realistica, più lavoro)?
6. Dove pubblicare: patch.gg (community di remix), itch.io, dominio proprio?
7. Il codice sarà open source (MIT come il riferimento) fin da subito?
8. Il Duello è una priorità commerciale o un "nice to have"?

---

## 21. Appendici

### A. Indici dei landmark (MediaPipe Hand Landmarker, 21 punti)
| Indice | Punto | Indice | Punto |
|---|---|---|---|
| 0 | Polso | 11 | Medio DIP |
| 1 | Pollice CMC | 12 | Medio punta |
| 2 | Pollice MCP | 13 | Anulare MCP |
| 3 | Pollice IP | 14 | Anulare PIP |
| 4 | Pollice punta | 15 | Anulare DIP |
| 5 | Indice MCP | 16 | Anulare punta |
| 6 | Indice PIP | 17 | Mignolo MCP |
| 7 | Indice DIP | 18 | Mignolo PIP |
| 8 | Indice punta | 19 | Mignolo DIP |
| 9 | Medio MCP | 20 | Mignolo punta |
| 10 | Medio PIP | | |

Output per mano: `landmarks` (x, y normalizzati all'immagine, z relativo al polso), `worldLandmarks` (metri, origine al centro geometrico della mano), `handedness` (+ score).

### B. Configurazione di partenza del Hand Landmarker
```ts
const vision = await FilesetResolver.forVisionTasks('/wasm');   // self-host, non CDN in prod
const landmarker = await HandLandmarker.createFromOptions(vision, {
  baseOptions: { modelAssetPath: '/models/hand_landmarker.task', delegate: 'GPU' },
  runningMode: 'VIDEO',
  numHands: 2,
  minHandDetectionConfidence: 0.6,
  minHandPresenceConfidence: 0.6,
  minTrackingConfidence: 0.5,
});
// per frame (nel Worker):
const res = landmarker.detectForVideo(bitmap, timestampMs);   // timestamp monotono
bitmap.close();
```

### C. Filtro One Euro — parametri iniziali (da tarare nel Gesture Lab)
| Parametro | Cursore/mira | Feature dita (curl) |
|---|---|---|
| `minCutoff` (Hz) | 1,0 | 1,5 |
| `beta` | 0,02–0,05 (coord. normalizzate) | 0,01 |
| `dCutoff` (Hz) | 1,0 | 1,0 |

Logica: frequenza di taglio = `minCutoff + beta × |velocità|` → molto liscio da fermi, reattivo in movimento.

### D. Glossario
- **Intento**: richiesta di gameplay indipendente dal dispositivo (es. "lancia con carica 0,7 in questa direzione").
- **Primitiva di effetto**: blocco riusabile di comportamento (esplosione, campo di forza…).
- **Isteresi**: soglie diverse per entrare e uscire da uno stato, contro lo sfarfallio.
- **Back-pressure**: non accettare lavoro nuovo finché quello in corso non è finito, per non accumulare ritardo.
- **Corpo dormiente**: corpo fisico che il motore non simula finché qualcosa non lo disturba.
- **Grafo di supporto**: relazioni "poggia su" tra pezzi, usate per il crollo.

### E. Fonti consultate
- Pagine di gioco e schede: vibegamer.io/game/small-magic, neongamewall.com/game/small-magic, browsergaming.com (sezione Claude Fable 5.2).
- Post X di Blendi (@BlendiByl) del 14, 27, 28 e 29 novembre 2026 (lancio, Cleave, distruzione del prato, demo con le mani).
- Documentazione Google AI Edge: MediaPipe Hand Landmarker e Gesture Recognizer per Web.
- Manuale three.js (WebGPURenderer, fisica); documentazione Rapier.js.
