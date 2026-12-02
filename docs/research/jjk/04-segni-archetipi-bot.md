# 04 — Segni delle mani, archetipi e bot (ispirazione Jujutsu Kaisen)

Nota di metodo: sintesi con parole mie. Tre etichette: **[Verificato]** = confermato da una fonte effettivamente consultata (sezione 9); **[Canone, non verificato]** = dalla mia conoscenza dell'opera, non confermato da fonti in questa revisione; **[Design]** = interpretazione o proposta mia, comprese tutte le cifre. Limite: il wiki Fandom risponde con errore 402 agli strumenti di fetch, quindi la verifica si basa su articoli di stampa/guide (Sportskeeda, Pinkvilla, SI, BlueStacks, ecc.), non sul wiki. Il gioco userà nomi e design originali.

## 1. Sommario

- Nell'opera i segni delle mani sono quasi sempre un **innesco/focalizzazione**: servono ad attivare un'espansione di dominio, a evocare shikigami (spesso con ombre a forma di animale), a stabilizzare tecniche particolari. Le cantilene sono invece un **moltiplicatore** con rischio: dichiarare o recitare una condizione rende la tecnica più forte o ne rivela l'effetto.
- Il tracking MediaPipe regge bene pose a **una mano con dita ben separate** e pose a due mani **non sovrapposte**. È inaffidabile con dita intrecciate, mani che si coprono a vicenda, polsi ruotati di taglio verso la camera e dita ravvicinate a forma di ombra animale.
- Proposta chiave: **"Intonazione"** = sequenza di 2–3 pose semplici (già nel catalogo: palmo aperto, pugno, pinch, V, indice, tre dita) entro una finestra di tempo; ogni sequenza completata dà un bonus al lancio successivo. Più lunga la sequenza, più potente ma più scoperta.
- Archetipi proposti (5 classi + loadout a 3 slot): Evocatore di Ombre, Tiratore a distanza, Lottatore, Custode (barriere/supporto), Copista. Le classi cambiano **risorse e regole**, non solo le statistiche.
- Bot a tre livelli (facile/intermedio/difficile) definiti da pochi parametri: tempo di reazione, errore di mira, uso di schivata/parata/combo/dominio, e un tetto ai "trucchi" che possono usare.

## 2. Segni delle mani nell'opera (ruolo meccanico)

Famiglie di segni ricorrenti:

1. **Segno di dominio (espansione).** **[Verificato]** Ogni utente ha un segno proprio e l'espansione di dominio ne richiede uno; i segni hanno un significato simbolico legato al personaggio (rimandi a divinità buddiste/indù, secondo le guide). Eccezione notata: il personaggio più forte può attivare il dominio con una mano sola, fatto presentato come caso particolare. Nel manga si è visto anche un utente aprire il dominio usando il segno di un altro, cosa che le fonti trattano come eccezione. Il dominio garantisce il colpo a segno; contromisure: scontro di domini, cercare falle, tappare le falle. Ruolo del segno: *attivazione* e *firma* leggibile. **[Design]** Il segno è anche una finestra in cui l'avversario capisce cosa sta per accadere.
2. **Segno di evocazione degli shikigami.** **[Verificato]** Nella tecnica delle Dieci Ombre gli shikigami diversi dal primo (i due cani) si evocano con segni delle mani e vanno prima domati con un rituale; i cani non lo richiedono. Possono essere richiamati in qualsiasi momento. **[Canone, non verificato]** Le ombre sul muro a forma di animale. Ruolo: *scelta di cosa si evoca* tramite la forma.
3. **Segni di concentrazione per tecniche specifiche.** **[Canone, non verificato]** Alcuni utenti usano segni per focalizzare l'energia in tecniche delicate. Ruolo: *abilitazione*.
4. **Segni difensivi/di barriera.** **[Canone, non verificato]** Mani in posizione di sigillo per erigere o mantenere un velo. **[Design]** Nel gioco: posa tenuta = barriera attiva.
5. **Cantilene e vincoli.** **[Verificato, con correzione]** Correggo la versione precedente: nelle fonti consultate la cantilena non è un semplice "boost". Un esempio citato è un vincolo in cui un personaggio doveva caricare energia, fare un segno e recitare una cantilena prima di una tecnica, rendendola più lenta e utilizzabile in modo limitato (cioè la preparazione è il *costo* che compra qualcosa). Il potenziamento viene dai **vincoli** in generale: patti con condizioni che possono aumentare o ridurre la potenza (esempio: rivelare l'effetto della tecnica all'avversario dà una spinta; rompere il vincolo toglie il bonus; una restrizione autoimposta limita l'output in certi contesti). Le guide notano che l'opera non spiega i vincoli fino in fondo, quindi parte è interpretazione dei fan.

**[Design]** Il filo comune è: *gesto o condizione = scelta di rischio*. Il costo è tempo e visibilità; il guadagno è potenza, precisione o accesso a una tecnica altrimenti non disponibile. Il gesto non è decorazione.

Trade-off velocità/potenza: **[Verificato]** esiste come logica dei vincoli (preparazione/condizione in cambio di effetto); **[Canone, non verificato]** l'idea che gli esperti riducano la preparazione.

## 3. Fattibilità con la webcam + proposta di segni originali

### 3.1 Valutazione dei segni dell'opera

| Tipo di segno | Descrizione in termini di dita/mani | Fattibilità MediaPipe |
|---|---|---|
| Dominio (mani giunte/incrociate) | Due mani vicine, dita parzialmente sovrapposte | **Bassa**: occlusione reciproca, landmark che saltano tra le mani, scambio destra/sinistra |
| Ombre animali | Dita ravvicinate e piegate a formare muso/orecchie, spesso con mani sovrapposte | **Molto bassa**: forma ambigua, auto-occlusione, poche differenze nei landmark |
| Dita intrecciate | Falangi interlacciate | **Molto bassa**: il modello perde l'identità delle dita |
| Mano singola con 1–2 dita (indice/medio) | Indice e medio estesi, altre piegate | **Alta**: stato di estensione chiaro |
| Mani giunte a preghiera (palmi affiancati, di taglio) | Palmi uniti verticalmente | **Media-bassa**: di taglio le mani sono sottili e si coprono |
| Cerchio/pinch | Pollice-indice a contatto | **Alta** (se la mano è frontale) |

Cause tecniche generali (conoscenza del modello, stima): (a) occlusione tra le mani e auto-occlusione; (b) polso ruotato di taglio → la profondità stimata è rumorosa; (c) specchiatura della webcam che scambia etichetta destra/sinistra (va deciso una volta se il flusso è speculare); (d) dita ravvicinate → landmark che "collassano"; (e) luce scarsa, sfondo caotico; (f) latenza e jitter (servono isteresi e finestre temporali, già previste dal progetto).

Regole di robustezza per i segni nuovi **[Design]**:
1. Preferire **una mano** a due; usare le due mani solo con mani **separate** (distanza polso-polso > soglia), mai sovrapposte.
2. Basare il riconoscimento su **estensione delle dita + orientamento del palmo**, non su geometrie fini.
3. Differenziare i segni per **molte dita di differenza** (es. 1 dito vs 3 vs 5), non per sfumature.
4. Richiedere **tenuta** (150–300 ms) con isteresi, e **rilascio esplicito**.
5. Per le sequenze, finestra massima tra le pose (es. 1,2 s) e tolleranza a un frame perso.
6. Mai far dipendere la sopravvivenza da un segno: sempre un fallback mouse/tastiera.

### 3.2 Segni originali proposti

| Nome originale | Descrizione dita/mani | Affidabilità prevista | Uso nel gioco |
|---|---|---|---|
| **Sigillo Aperto** | Palmo aperto, 5 dita estese, rivolto in avanti | Alta | Base di barriera/parata mentre tenuto; inizio di molte intonazioni |
| **Sigillo Chiuso** | Pugno | Alta | Carica di attacco ravvicinato; chiusura di una intonazione ("sigilla" il bonus) |
| **Sigillo Ago** | Solo indice esteso (puntare) | Alta | Mira/lancio a distanza preciso; fa da "bersaglio" per tiri guidati |
| **Sigillo Forbice** | Indice+medio (V) | Alta | Cambio forma: lancio a ventaglio/doppio proiettile; selezione dell'evocazione "predatore" |
| **Sigillo Tre** | Tre dita estese (pollice-indice-medio o indice-medio-anulare) | Media-alta | Evocazione "ombra" di tipo diverso dalla V |
| **Sigillo Cerchio** | Pinch pollice-indice, altre dita estese | Alta | Selezione di precisione, "raccolta" di mana; breve ricarica |
| **Sigillo Doppio Palmo** | Due palmi aperti, **mani separate** (polsi lontani) davanti al busto, dita verso l'alto | Media-alta | Barriera ampia (Custode); mantiene il campo finché tenuto |
| **Sigillo Specchio** | Una mano palmo aperto + una mano pugno, separate | Media | Attiva copia/riflesso (Copista) |
| **Sigillo Corona** | Due indici puntati l'uno verso l'altro senza toccarsi, davanti al volto | Media | Innesco del "Dominio" originale (vedi sotto) |
| **Sigillo Inchino** | Le due mani si avvicinano dall'alto in basso come "bow" | Media (movimento già nel catalogo) | Rituale di dominio/chiusura di cantilena lunga |
| **Battito** | Applauso (clap): mani che si toccano e si riaprono | Media: il contatto è breve, ma il movimento è netto | Rilascia/annulla un effetto; interrompe una barriera; "reset" di carica |
| **Segni a ombra semplificati** | *Non* animali: solo **3 pose a una mano** assegnate a 3 evocazioni (Ago = scout, Forbice = predatore, Tre = guardiano) | Alta | Sostituisce le ombre animali: la **forma della mano sceglie l'evocazione**, senza richiedere sovrapposizioni |

Il Sigillo Corona è quello che più ricorda il "segno di dominio" mantenendo mani **non sovrapposte**: il riconoscimento è "due indici estesi, punte vicine (distanza < soglia) ma non in contatto, mani entro una certa altezza". Rischio: falsi positivi se il giocatore indica con due mani; mitigarlo richiedendo la tenuta per ~0,5 s e che le altre dita siano chiuse.

## 4. Incantesimi/cantilene come meccanica (risk/reward)

**[Verificato, vedi sezione 2]** Nell'opera il potenziamento nasce dai vincoli (condizioni accettate, anche rivelare l'effetto al nemico); la preparazione con segno e cantilena è un costo che limita la tecnica. L'"Intonazione" qui sotto è quindi una **traduzione di design** dell'idea "condizione/esposizione in cambio di potenza", non una meccanica canonica.

**[Design] Proposta "Intonazione" per Manomagia:**

- Una **intonazione** è una sequenza di 2–3 pose semplici eseguite in ordine entro una finestra (es. Palmo → Pugno; Ago → V → Palmo). Il riconoscitore è una piccola macchina a stati già prevista dall'architettura (sequenze come dati).
- Quando la sequenza si completa, si accumula una **carica d'intonazione** (livello 1–3) che si consuma sul **prossimo incantesimo**.
- Effetti per livello (numeri iniziali, da bilanciare in `src/combat/rules.ts`): L1 +20% danno o raggio; L2 +40% e un effetto secondario (rallentamento, spinta); L3 +70% e rende l'incantesimo non interrompibile da una parata.
- **Costi/rischi** (il cuore del risk/reward):
  - Tempo: ogni posa richiede tenuta; durante l'intonazione la velocità di movimento cala o il mana si scarica lentamente.
  - Visibilità: l'avversario (e il bot) vede un indicatore "sta intonando" con livello — informazione sempre mostrata anche a grafica bassa (regola del progetto).
  - Interruzione: un colpo subìto durante l'intonazione la azzera.
  - Scadenza: la carica svanisce dopo ~6 s se non usata.
- **Intonazione "a vuoto" vs "dichiarata"**: variante in cui il giocatore sceglie *prima* quale incantesimo sarà il prossimo; se dichiarato, bonus maggiore ma il nemico vede quale.
- **Soglia di abilità**: una skill passiva (o una classe) riduce il numero di pose richieste, sull'esempio di chi nell'opera non ha bisogno di preparazione.
- Modalità input: con mouse/tastiera la stessa intonazione è una sequenza di tasti (1-2-3) o una pressione tenuta: parità di potenza, così la webcam non è obbligatoria né sovra-ricompensata.

## 5. Archetipi di combattenti → proposta di classi/loadout

**[Canone, non verificato in questa revisione]** Categorie nell'opera:
- *Gradi* (da principiante a speciale): rappresentano scala di potere, non stile.
- *Tecniche a distanza*: proiettili, onde, manipolazione di energia.
- *Lottatori ravvicinati*: corpo a corpo, potenziamento fisico, spesso con energia usata per rinforzarsi.
- *Evocatori di shikigami*: combattono tramite creature richiamate.
- *Specialisti di barriera/dominio*: terreni, veli, espansioni.
- *Supporto/guaritori*: pochi, perché la guarigione è rara e costosa.
- *Copia/imitazione*: replica tecniche altrui.
- *Utenti di armi senza energia*: forza fisica e strumenti, immuni a certe regole.
- *Spiriti maledetti vs stregoni*: i primi nascono dal rancore, spesso con tecniche innate e meno limiti; i secondi usano disciplina e regole.

**[Design]** Proposta di cinque **classi** per Manomagia (scelta a inizio partita; le abilità restano file in `content/spells/`):

| Classe | Fantasia | Risorsa/regola distintiva | Gesti chiave | Debolezza |
|---|---|---|---|---|
| **Evocatore d'Ombre** | Shikigami | Slot evocazione (max 2 attive); le creature costano mana continuo | Ago/Forbice/Tre scelgono la creatura | Fragile se le creature muoiono |
| **Tiratore** | Tecnica a distanza | Proiettili precisi; bonus al colpo a mira | Ago, push, sweep | Debole da vicino, mana alto |
| **Lottatore** | Corpo a corpo | Aura difensiva fisica, scatti; il mana diventa "ritmo" (combo) | Pugno, push/pull | Pochi strumenti a distanza |
| **Custode** | Barriere e supporto | Barriera tenuta con Doppio Palmo; cura lenta di sé/alleati | Doppio Palmo, Palmo aperto | Poco danno, richiede posizione |
| **Copista** | Imitazione | Registra l'ultimo incantesimo subìto e lo riusa una volta | Specchio, Cerchio | Dipende dal nemico |

Loadout (proposta): **3 slot incantesimo + 1 slot "firma"** (il dominio/ultimo) + **1 intonazione scelta** fra 3 offerte dalla classe. Variante "Senz'aura" **[Design]**: modificatore che toglie le aure/difese magiche ma dà bonus fisico e immunità a certi effetti, richiamando gli utenti di armi.

Il **grado** si traduce in progressione del bot/profilo (non in nuove statistiche per il giocatore): è un'etichetta per scalare difficoltà (vedi sezione 6).

## 6. Bot nemici: tre livelli di difficoltà

Gli avversari appaiono nella sandbox e combattono il giocatore. Tutti usano le stesse regole del giocatore (core puro): la difficoltà è nei **parametri**, non nei trucchi. Valori iniziali **[Design]**, da tarare in test.

| Parametro | Facile | Intermedio | Difficile |
|---|---|---|---|
| Tempo di reazione a un tuo attacco | 600–900 ms | 300–450 ms | 120–220 ms |
| Errore di mira (angolo, deviazione standard) | 8–10° | 3–5° | 0,8–1,5° + anticipo del bersaglio in movimento |
| Cadenza di lancio | 1 incantesimo / 2,5 s | 1 / 1,4 s | 1 / 0,8 s, con priorità a incantesimi efficaci |
| Schivata | Raramente, solo per caso (15%) | Schiva proiettili visibili (50%) | Schiva con anticipo e cambia direzione (75%) |
| Parata/barriera | No | Sì, se non sta lanciando (40%) | Sì, con tempismo; la rompe per contrattaccare |
| Combo | Singoli colpi | Due colpi concatenati | Catene di 3–4 con mana pianificato |
| Intonazione | Mai | A volte, solo a distanza di sicurezza | Sempre quando sicuro; la annulla se minacciato |
| Dominio/ultimo | Mai | Una volta a metà vita | Quando il giocatore è senza difese o a vita bassa; sa quando evitarlo |
| Gestione mana | Lo spreca | Fa pausa a mana basso | Sfrutta la ricarica e aspetta le finestre |
| Posizionamento | Fermo/avanza dritto | Gira intorno, usa ostacoli | Gioca gli spazi, copre, sfrutta la verticalità |
| Lettura del giocatore | Nessuna | Ricorda l'ultimo incantesimo | Impara il pattern (spam → contromossa) con un modello semplice |

Regole comuni di correttezza ("fair play"):
- Il bot **non legge input nascosti**: percepisce solo ciò che il giocatore può vedere (inclusa la carica/intonazione visibile).
- Reazione e mira usano **rumore deterministico seedato** (coerente con `combat` puro): riproducibile nei test.
- **Budget di reazione**: il bot non può rispondere a un evento prima del suo tempo di reazione; questo evita scatti "impossibili" ed è testabile.
- **Rubber-banding** opzionale e dichiarato: nessuno nascosto.
- Architettura: albero di comportamento o utility AI con stati *Avvicina / Mantieni distanza / Attacca / Difendi / Ripiega*; ogni livello è un file di dati con le soglie sopra.
- Variante "grado": etichette che mescolano le tre difficoltà con una classe del bot (es. un bot Custode difficile = barriera e contrattacchi; un bot Evocatore facile = evoca e resta fermo).

## 7. Come l'hanno fatto i videogiochi ufficiali

**Jujutsu Kaisen Cursed Clash** (Bandai Namco, uscito a inizio febbraio 2024 su console e PC; le fonti divergono di un giorno, 1 o 2 febbraio):
- **[Verificato]** Combattimento 2v2 a squadre in arena 3D, con squadra scelta fra stregoni e spiriti maledetti; le combinazioni di personaggi creano sinergie e i due compagni possono eseguire un attacco congiunto su un avversario. Barre di energia che si riempiono nel tempo: a energia massima il personaggio ottiene la sua abilità definitiva. Roster oltre quindici personaggi, modalità storia basata sulla prima stagione e sul film. Accoglienza critica mista/negativa secondo l'aggregatore Metacritic.
- **[Non verificato]** Come si comporti l'IA e come cambino i livelli di difficoltà: le fonti consultate non lo dicono. Ciò che avevo scritto prima su schivata/difesa e IA "di base" era supposizione e va considerato rimosso.

**Jujutsu Kaisen Phantom Parade** (mobile/PC, RPG a turni):
- **[Verificato]** Combattimento a turni con squadre fino a quattro personaggi principali più uno di riserva; le abilità si scelgono per personaggio prima dello scontro; agisce prima la parte con potenza di combattimento più alta; c'è battaglia automatica e velocità doppia. Triangolo di attributi per colore (rosso batte verde, verde batte blu, blu batte rosso; il giallo è neutro). Ogni personaggio ha un ruolo, ma le fonti consultate non elencano le classi in dettaglio (un personaggio di cura è citato come esempio). Recensioni su Steam miste.
- **[Non verificato]** Come i nemici scalino di difficoltà e se ci siano boss a fasi: non l'ho trovato; l'affermazione precedente è ritirata.

**Lezioni, tutte [Design]** (ricavate dai dati verificati, non dall'IA dei giochi):
1. Cursed Clash lega la potenza finale a una **barra che si riempie**: ottimo modello per un "dominio" nel nostro 1v1.
2. Le **sinergie fra due personaggi** diventano nel nostro caso sinergie fra classe, slot e intonazione.
3. Phantom Parade mostra che un **triangolo semplice di attributi** rende leggibili i controgioco; potremmo avere un mini-triangolo fra tipi di incantesimo (a distanza, ravvicinato, barriera).
4. Per l'IA non abbiamo un modello ufficiale da copiare: la sezione 6 è interamente progettata da noi.

## 8. Proposte prioritarie per Manomagia

1. **Prima priorità — Intonazione a 2 pose**: riusa il catalogo di pose esistente; un solo test sintetico per sequenza; un bonus +20/+40%. Costo basso, impatto alto, mantiene il fallback tastiera.
2. **Evocazione per forma della mano**: tre pose a una mano (Ago/Forbice/Tre) scelgono tre creature semplici. Sostituisce le ombre animali (non fattibili) con segni robusti.
3. **Bot a tre livelli** come tre file di dati con i parametri della tabella; parametri di reazione e mira come campi numerici in `rules.ts`/`content`. Prima versione: solo Tiratore (facile/intermedio/difficile) in sandbox.
4. **Classi minime (3 su 5)**: Tiratore, Lottatore, Custode (le più semplici da implementare); Evocatore e Copista nella fase successiva.
5. **Dominio originale con Sigillo Corona + Inchino** come ultimo del loadout: area a tempo, leggibile e contrastabile; si attiva solo con barra piena e rischia l'interruzione.
6. **Informazione sempre visibile**: indicatore di intonazione e carica del nemico, anche con grafica minima.
7. **Telemetria di riconoscimento in debug**: percentuale di riuscita per segno, per calibrare soglie e decidere quali segni tenere (se un segno non supera ~90% di riuscita con 2 mani, declassarlo a bonus opzionale).
8. **Fallback sempre presente**: ogni segno ha un equivalente tasto/clic con la stessa potenza.

## 9. Fonti

Effettivamente consultate (riassunte, nessuna citazione estesa):
- Domini, segni e vincoli: https://sportskeeda.com/anime/all-13-jujutsu-kaisen-domain-expansion-hand-signs-meanings ; https://www.sportskeeda.com/anime/what-is-domain-expansion-in-jujutsu-kaisen ; https://sportskeeda.com/anime/sukuna-copied-dead-character-s-hand-sign-open-domain-jujutsu-kaisen-chapter-258 ; https://www.escapistmagazine.com/jujutsu-kaisen-domain-expansions-explained/ (contromisure ai domini; non parla dei segni)
- Vincoli e cantilene: https://sportskeeda.com/anime/all-6-binding-vows-sukuna-made-jujutsu-kaisen-s-shinjuku-showdown-arc-ranked-chronologically ; https://www.pinkvilla.com/entertainment/anime/jujutsu-kaisen-what-is-a-binding-vow-heres-how-they-work-1311186 ; https://sportskeeda.com/anime/jujutsu-kaisen-s-3-impactful-binding-vows-3-little-impact
- Shikigami e Dieci Ombre: https://beebom.com/jujutsu-kaisen-megumi-ten-shadows-technique-explained
- Cursed Clash: https://www.si.com/esports/fgc/jujutsu-kaisen-cursed-clash-roster ; https://animenewsnetwork.com/news/2023-10-05/jujutsu-kaisen-cursed-clash-2v2-fighting-game-trailer-previews-3-more-characters/.203172 ; https://news.xbox.com/en-us/2024/02/01/jujutsu-kaisen-cursed-clash (informazioni ricavate dai risultati di ricerca, non da lettura integrale)
- Phantom Parade: https://www.bluestacks.com/blog/game-guides/jujutsu-kaisen-phantom-parade/jjkp-beginners-guide-en.html ; https://www.pocketgamer.com/jujutsu-kaisen-phantom-parade/gameplay (da risultati di ricerca) ; https://store.steampowered.com/app/4224240
- MediaPipe (non riverificato in questa revisione, conoscenza generale): https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker

Non consultabile: il wiki Fandom (errore 402 per gli strumenti di fetch). Restano quindi **da verificare**: ombre animali per le evocazioni, segni di concentrazione e di barriera, classificazione in gradi e archetipi della sezione 5, IA e difficoltà dei due giochi, tabella dei ruoli di Phantom Parade.

**Sempre stime di design (non verificabili):** tutte le cifre di sezione 6 (tempi di reazione, errori di mira, percentuali), i bonus di intonazione, le percentuali di affidabilità dei segni (sezione 3), le cinque classi e i loadout.
