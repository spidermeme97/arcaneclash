# 02 — Tecniche innate ed Espansione del dominio (ispirazione meccanica)

Nota di metodo: tutto è riassunto con parole mie. **[Canone]** = fatto dell'opera; **[Interpretazione]** = mia lettura o proposta. Alcuni wiki (fandom) rispondevano con errore 402 e le fonti web trovate sono secondarie e fan-oriented: molti dettagli fini (burnout, divulgazione, tecniche "massime", contromisure specifiche) vengono dalla mia conoscenza pregressa dell'opera e sono marcati **[Da verificare]**. Nomi, personaggi e grafica NON vanno riusati: le proposte usano nomi originali.

## 1. Sommario

- Una tecnica innata è una regola speciale legata a una persona: ha un costo, un ingresso (come si attiva), un effetto e spesso estensioni e una variante inversa. Il fascino è che ogni tecnica è un piccolo sistema con limiti propri.
- Il potere cresce con tre leve: **estensioni** (varianti più costose), **divulgazione** (dichiarare le regole al nemico per rafforzarsi) e **vincoli** (rinunciare a qualcosa per ottenere di più).
- L'Espansione del dominio è la mossa finale: crea uno spazio chiuso in cui la tecnica dell'utente non si può evitare. È un gioco a sé di tempo, risorse e contromisure.
- Il design è ricco di **counter con costi diversi** (dominio contro dominio, dominio semplice, uscite fisiche): ottimo per un duello 1v1.
- Per Manomagia propongo: tecniche come dati, un catalogo di archetipi costruibili con le primitive esistenti più poche nuove, e un sistema "Santuario" con gesto a mani unite, area a colpo garantito, tiro alla fune tra due santuari, contromisure e burnout.

## 2. Struttura di una tecnica innata (modello dati)

**[Canone]** Ogni stregone ha di norma una sola tecnica innata, legata al talento o all'ereditarietà; si usa spendendo energia (da noi: mana). Esiste una forma base, a volte estensioni, una versione "massima" molto costosa e, rarissima, una variante inversa con effetto opposto (es. attrarre invece di respingere). Dichiarare le regole della tecnica all'avversario ne aumenta la potenza (divulgazione/vincolo). Dopo un dominio la tecnica può restare inutilizzabile per un po' **[Da verificare]**.

**[Interpretazione]** Campi proposti per un file in `content/techniques/` (solo `src/sdk.ts`):

| Campo | Significato |
|---|---|
| `id`, `nome` | identificativo e chiave i18n |
| `archetipo` | etichetta (spazio, evocazione, copia...) per UI e bot |
| `base` | riferimento a uno spell data-driven (primitive di effetto) |
| `estensioni[]` | varianti `{ id, sblocco, costoMana, modificatori, gesto }` |
| `massima` | versione di punta: costo alto, cooldown lungo, requisito (mana pieno) |
| `inversa` | effetto opposto, attivato da un gesto distinto (es. palmo capovolto) |
| `risorsaPropria` | contatore interno (segni, cariche, slot di famigli, sangue) |
| `regole[]` | limiti dichiarabili ("solo bersagli visti", "solo in linea retta") |
| `divulgazione` | se il giocatore "dichiara" le regole (visibili anche all'avversario) ottiene bonus numerico |
| `vincoli[]` | rinunce volontarie con bonus (non muoversi, finestra breve) |
| `dominio` | definizione opzionale della versione dominio (§4) |
| `esaurimento` | durata e penalità dopo il dominio |
| `contromisure[]` | tag che dicono quali counter la annullano (silence, scudo, cerchio) |

La divulgazione è una meccanica pulita: mostrare la regola all'avversario in cambio di potenza. Coerente con la regola del progetto: nessuna informazione critica nascosta.

## 3. Catalogo di archetipi

### 3.1 Manipolazione dello spazio
- **Come funziona**: una barriera attorno all'utente rallenta tutto ciò che si avvicina; si può aprire per respingere o per attirare.
- **Perché diverte**: difesa fortissima ma con consumo di mana al secondo; si gioca sul tempo.
- **Regole**: scudo ad area con drenaggio continuo; si spegne con silence o mana a zero.
- **Costruzione**: `ward` + `forceField` + aura `slow`. Nuova primitiva: `reverseField` (inverte il segno della forza).

### 3.2 Evocazione (famigli d'ombra)
- **Come funziona**: si evocano creature da un serbatoio limitato; se muoiono non tornano nel round.
- **Regole**: 2–3 slot; ogni famiglio ha vita propria.
- **Costruzione**: AI creature esistenti + nuova primitiva `summonFamiliar` con budget di slot. Gesto: dito puntato per evocare, pugno per richiamare.

### 3.3 Copia / imitazione
- **Come funziona**: si registra un incantesimo subito e lo si riusa.
- **Regole**: memoria di 1–2 incantesimi, riuso con costo extra, icona copiata visibile al rivale.
- **Costruzione**: nuove primitive `recordSpell`/`replaySpell` sul log dei cast del combat core. Fa leggere l'avversario.

### 3.4 Proiezione a ritmo
- **Come funziona**: azioni a ritmo regolare danno bonus crescenti, una pausa fuori tempo punisce.
- **Regole**: contatore di combo; errore di ritmo = breve stordimento.
- **Costruzione**: aura `rhythm` con stack nel combat core; input a tempo (gesto ripetuto): molto adatto alle mani.

### 3.5 Trasformazione del corpo
- **Come funziona**: forma temporanea (arma al posto del braccio, armatura, velocità).
- **Regole**: durata finita; i danni subiti la accorciano.
- **Costruzione**: buff compositi esistenti + primitiva `stanceChange` (cambia l'insieme di incantesimi disponibili).

### 3.6 Tecniche "a regole"
- **Come funziona**: nell'area valgono regole nuove (niente proiettili, niente corsa, risposta obbligata); chi le infrange è punito.
- **Perché diverte**: regole leggibili ma sovversive; riempie di tattica.
- **Costruzione**: nuova primitiva `ruleZone` che controlla gli intenti (`InputFrame`) e applica stun/silence/danno. Un solo spell in `content/spells/`.

### 3.7 Parola di comando
- **Come funziona**: una parola o runa forza il bersaglio (fermati, indietreggia) ma il lanciatore subisce rinculo.
- **Costruzione**: aura `root`/`stun` + autodanno o perdita di mana; attivazione con runa disegnata. Con silence è disabilitata.

### 3.8 Marionette
- **Come funziona**: pupazzi seguono un programma di comandi; si controlla un'unità in modo semi-autonomo.
- **Costruzione**: AI creature con coda di comandi; `summonFamiliar` con `script`.

### 3.9 Risorsa corporea (sangue)
- **Come funziona**: si spende vita per potenza; il sangue diventa proiettile o laccio.
- **Costruzione**: costo in `hp` nella pipeline cast; rischio/ricompensa netti.

### 3.10 Taglio a danno certo
- **Come funziona**: tagli ravvicinati impossibili da schivare entro una distanza.
- **Costruzione**: `beam`/`explosion` con flag `ignoreDodge`.

Regola d'oro: ogni archetipo dichiara risorsa, ingresso, counter e finestra di vulnerabilità.

## 4. Espansione del dominio

### 4.1 Regole nell'opera
- **Requisiti [Canone]**: enorme quantità di energia e controllo; solo i più forti la completano, gli altri ottengono versioni incomplete. Si avvia con un sigillo delle mani (utile per la webcam).
- **Barriera**: di norma si crea prima uno spazio chiuso e lo si riempie con la tecnica. Esiste un dominio senza barriera chiusa ("aperto"): portata maggiore, ma l'avversario non è davvero intrappolato; è un compromesso di rischio.
- **Colpo garantito [Canone]**: dentro un dominio completo la tecnica dell'utente va a segno senza possibilità di schivata o parata normale.
- **Dominio incompleto**: senza barriera propria è instabile e il colpo garantito manca o è indebolito.
- **Scontro di domini [Canone]**: due domini sovrapposti si contendono lo spazio; prevale chi ha il dominio più raffinato/solido, il perdente viene sovrascritto e ne paga le conseguenze.
- **Contromisure [verificate su fonti secondarie, vedi §7]**:
  - *Dominio semplice*: piccola area di energia attorno al difensore, senza tecnica dentro, che annulla il colpo garantito. Si rompe in pochi secondi contro un dominio molto più forte e riduce soltanto il danno contro i domini aperti. Funziona anche contro attacchi fisici.
  - *Cesto d'Vimini Vuoto*: variante antica del dominio semplice. Si fa un sigillo con entrambe le mani e si resta fermi; si forma una cupola. Blocca il colpo garantito, non la tecnica in sé, quindi non funziona contro domini incompleti o non letali.
  - *Fioritura Cadente*: nessuna barriera; il corpo è rivestito di energia che reagisce al contatto con gli attacchi del dominio. Raggio minimo (solo il corpo), inutile contro colpi fisici, tecnica segreta delle tre grandi famiglie; le fonti discordano se annulli o solo attenui.
  - *Amplificazione del dominio*: versione mobile; un sottile strato del proprio dominio avvolge il corpo e annulla tecniche e colpi garantiti. Costo: finché è attiva non si può usare la propria tecnica (si combatte corpo a corpo), salvo passare rapidamente da una modalità all'altra; di solito non protegge dai colpi fisici.
  - Inoltre: fuga attraverso punti deboli della barriera e attacco alla barriera dall'esterno.
- **Esaurimento [Canone, fonti secondarie]**: dopo l'espansione la tecnica va in una sorta di timer di recupero (durata esatta non trovata). Un utente fa eccezione perché la sua tecnica si ricarica con un evento speciale; due dei più forti non hanno protezioni particolari. Un dominio senza barriera sembra evitare l'esaurimento perché non deve sostenere la parete. Quasi tutti possono espandere una volta al giorno; un solo personaggio può farlo più volte. Se il tempismo è sbagliato o l'utente è ferito, il costo è pesante.
- **Divulgazione/vincoli**: non confermati da nessuna fonte consultata (nessun risultato sui voti vincolanti); resta **[Da verificare]** e va trattata come mia interpretazione di design. Lo stesso per le tecniche "massime" e le estensioni.
- **Domini a regole**: in alcuni il colpo garantito è un verdetto o una condizione; più la regola è chiara, più è forte.

### 4.2 Sistema proposto: "Santuario" (nome originale)
Principio: una mossa ad alto rischio/ricompensa, leggibile subito, che chiude un ciclo di scambi.

**Risorsa e costo**
- Barra **Risonanza** (0–100) che si riempie infliggendo/subendo danno e con incantesimi chiave, non col tempo. Costo del Santuario: 100. Non attivabile con silence. Richiede mana minimo.

**Attivazione (gesto)**
- Mani: due palme unite poi aperte rapidamente, tenute 0,6 s (carica). Fallback tastiera: tenere premuto un tasto 0,6 s. Il gameplay riceve solo l'intento nell'`InputFrame`; test con mani sintetiche.
- Durante la carica il lanciatore è vulnerabile e l'avversario vede un indicatore "Santuario in preparazione" (informazione sempre visibile).

**Area e colpo garantito**
- Sfera con raggio fisso (es. 12 m), durata 8 s. Dentro, la tecnica dell'utente diventa `sureHit` (ignora schivata) ma con danno al secondo limitato da `rules.ts`, per evitare uccisioni istantanee.
- Variante "Aperto": raggio doppio, nessuna parete, durata minore, metà bonus, non blocca la fuga.

**Scontro tra due Santuari (tiro alla fune)**
- Se entrambi attivano entro 1,5 s: barra comune 0–100. Ogni giocatore la spinge con mana speso e input ritmico (gesto ripetuto/pulsante). Risoluzione deterministica nel combat core, senza `Math.random`. Il perdente subisce silence 3 s e perde la Risonanza. Opzionale: bonus iniziale in base a maestria.

**Contromisure (costi diversi)**
1. **Cerchio Minimo**: area piccola attorno al giocatore che annulla il sure-hit; consuma mana al secondo; gesto "mano a coppa".
2. **Spezza-pareti**: danno concentrato alla barriera; sopra una soglia ne riduce la durata.
3. **Uscita fisica**: arrivare entro 2 m dall'utente termina l'effetto (rischio alto).
4. **Contro-santuario**: lo scontro sopra.
5. **Dissolvenza**: buff di difesa con debuff di velocità per ridurre il danno.

**Esaurimento**
- Dopo il Santuario: `burnout` di 6–10 s, tecnica base disattivata e mana a metà ritmo; raddoppia se si perde lo scontro o si viene interrotti. Se non chiudi la partita, sei esposto.

**Implementazione**: stato `domain { fase, timer, owner, raggio }`, aura `burnout` e funzione `resolveClash` in `src/combat` (puro). Le modalità consumano soltanto stato ed eventi. Nuove primitive: `domainZone`, `sureHit`, `clashBar`.

## 5. Come l'hanno trasformato i videogiochi ufficiali

- **Cursed Clash**: Wikipedia en conferma solo struttura e modalità (16 personaggi nel gioco base, squadre di due contro CPU o online, storia tratta dalla prima stagione e dal film, DLC successivi) e non descrive meccaniche di dominio. La meccanica del dominio come super mossa legata a una barra, con minigioco di scontro quando entrambi attivano e perdente indifeso a barra azzerata, resta da una guida non ufficiale (ProGameGuides): **[Da verificare]** su fonte ufficiale.
- **Phantom Parade**: RPG a turni con abilità finali per personaggio; per alcuni l'ultimate coincide con il dominio, e il "dominio semplice" compare come abilità secondaria. Triangolo elementale e consiglio di "rompere" il bersaglio prima dell'ultimate: da pagine store e guide, non da fonte ufficiale dettagliata.
- **Lezione [Interpretazione]**: i giochi riducono il dominio a barra + sequenza spettacolare + vittoria condizionata; lo scontro diventa minigioco e la barriera diventa arena. In un duello in browser conviene restare interattivi, non cinematici.

## 6. Proposte prioritarie per Manomagia

1. **Santuario con tiro alla fune**: Risonanza, area sure-hit 8 s, burnout, gesto a palme unite. Picco di tensione del duello.
2. **Cerchio Minimo**: counter economico e leggibile, ottimo per il bot.
3. **Dichiarazione**: ogni tecnica può esporre la propria regola in cambio di bonus; rischio trasparente.
4. **Zona del Patto**: `ruleZone` basata sugli intenti, un solo spell in `content/spells/`.
5. **Eco e Ombre Fedeli**: `recordSpell` e `summonFamiliar` con slot, sfruttando AI creature e log dei cast.

Ordine consigliato: 2 e 4 (piccoli, testabili), poi 1, poi 3, infine 5. Ogni modulo con test Vitest; i gesti con mani sintetiche.

## 7. Fonti

Via web (secondarie, fan-oriented):
- https://www.escapistmagazine.com/jujutsu-kaisen-domain-expansions-explained/
- https://www.cbr.com/jujutsu-kaisen-every-domain-expansion-revealed-so-far-and-their-users/
- https://www.sportskeeda.com/anime/what-is-domain-expansion-in-jujutsu-kaisen
- https://sportskeeda.com/anime/what-anti-domain-techniques-jujutsu-kaisen
- https://deltiasgaming.com/?p=80809
- https://progameguides.com/?p=927592 (clash in Cursed Clash)
- https://www.sportskeeda.com/anime/how-cursed-technique-reversal-works-jujutsu-kaisen-explained
- https://bandainamcoent.com/games/jujutsu-kaisen-cursed-clash
- https://store.steampowered.com/app/4224240 e https://www.pocketgamer.com/jujutsu-kaisen-phantom-parade/gameplay
Lette in seconda tornata di verifica (la wiki fandom non è stata usata):
- https://www.animeexplained.com/explained/jujutsu-kaisen-anti-domain-techniques-explained/ (dominio semplice, cesto, fioritura, amplificazione)
- https://gamerant.com/jujutsu-kaisen-jjk-best-anti-domain-techniques/ (conferma dei limiti delle contromisure)
- https://en.wikipedia.org/wiki/Jujutsu_Kaisen:_Cursed_Clash (modalità e roster, nessuna meccanica di dominio)
- Risultati di ricerca (Sportskeeda, Escapist) per esaurimento, frequenza dei domini e dominio senza barriera.
Non trovati: durata del burnout, voti vincolanti/divulgazione, tecniche massime: restano [Da verificare].
