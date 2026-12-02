# JJK — 01 Energia maledetta (fondamentali)

> Ricerca di riferimento per Manomagia. Tutto è riassunto con parole nostre; nomi, personaggi e grafica NON vanno usati nel gioco (nomi originali in sez. 4).
> Aggiornamento: vedi la marcatura verificato/non verificato in ogni sezione e in coda alle fonti.
> Nota sulle fonti: le pagine del fandom wiki ufficiale rispondevano 402 al fetch automatico, quindi i fatti "canon" vengono da snippet di ricerca (Sportskeeda, ComicBook, Bandai Namco, ecc.) più la conoscenza generale dell'opera. Dove un dettaglio non è stato verificato in rete lo marco **[da verificare]**. Le parti "Proposte" e i numeri di bilanciamento sono interpretazione nostra, non canon.

## 1. Sommario

- L'energia maledetta nasce dalle emozioni negative umane; quasi tutti ne hanno un po', pochi la controllano. Ci sono tre assi distinti: capienza, flusso, efficienza.
- **Rinforzo** (corpo/armi) = stesso pool usato come buff continuo, concentrato dove serve: attacco e difesa si spartiscono la stessa risorsa.
- **Tecnica inversa** (cura) = energia positiva da due negative: difficile, costosa, richiede concentrazione, quindi rischiosa in combattimento.
- **Colpo nero** = colpo fisico con energia applicata in una finestra di tempo minuscola: critico a timing, seguito da uno stato di "flow" che facilita la ripetizione.
- **Voti vincolanti / restrizione celeste** = limitazioni (scelte o innate) in cambio di potenza: modificatori scelti dal giocatore con rischio visibile.
- **Dominio semplice / barriere** = contromisure a basso costo contro effetti "garantiti"; **percezione** = informazione sull'energia altrui.
- La fatica è soprattutto esaurimento dell'energia: senza, perdi rinforzo, cura e tecniche.
- I gradi (4 → speciale) sono una scala di potenza utile per IA e bilanciamento.

## 2. Meccaniche

### 2.1 Energia: origine, quantità, efficienza

**Nell'opera (canon, sintesi).** Deriva dalle emozioni negative; ogni persona ha un serbatoio e una capacità di emissione diversi, e un controllo fine permette di ottenere di più con meno. Non esistono tabelle numeriche ufficiali; i confronti sono narrativi.

**Perché è interessante.** Tre assi (capienza, flusso, rendimento) producono build diverse; un solo "mana" le appiattisce.

**Regole proposte.**
- Risorsa `vigore` (0–100) accanto al mana, con `flusso` (tetto di spesa al secondo, es. 40/s) e `rendimento` (moltiplicatore costi 0,7–1,3).
- Il rendimento migliora con la precisione del gesto (mano stabile durante la carica: -15% costo): premia la padronanza.
- Regen ~4/s a riposo, 0 mentre rinforzi. Numeri in `src/combat/rules.ts`.

**Architettura.** Nuova risorsa in `src/combat` (puro, deterministico), letta dalle regole di lancio come cooldown e cariche. Il kernel non cambia.
**Gesti.** Pugno chiuso fermo = concentrazione (ricarica lenta, movimento ridotto).

### 2.2 Rinforzo di corpo e armi

**Nell'opera.** Far circolare energia nel corpo aumenta forza, velocità, riflessi e resistenza; applicata a un oggetto lo rende più resistente e tagliente. Concentrarla nel punto di impatto o di parata rende più che spalmarla.

**Interesse.** Allocazione continua: difesa o attacco? È il "verbo" quotidiano del combattimento.

**Regole.**
- Aura `rinforzo` con tre posture esclusive: *guardia* (-30% danno subito, -10% velocità), *impeto* (+25% danno inflitto), *neutro*. Costo 3 vigore/s.
- Vigore a zero: la posture cade e il danno subito sale (+20%, "scoperto").

**Architettura.** Nuovo `AuraKind` con moltiplicatori in/out nella pipeline di danno; primitiva `imbue` per potenziare proiettili/armi.
**Gesti.** Palmo aperto = guardia; pugno = impeto; cambio rapido = cambio postura.

### 2.3 Tecnica inversa (cura)

**Nell'opera.** **Non verificato su Wikipedia** (la pagina en non cita la tecnica inversa; resta lo snippet Sportskeeda): moltiplicare due energie negative dà una positiva, usata per guarire anche ferite gravi. È molto difficile, poche persone la padroneggiano e richiede concentrazione.

**Interesse.** Una cura che ti rende vulnerabile è una decisione di rischio, non una pozione.

**Regole.**
- Canale di 2,5 s (regole di channel esistenti): +25–35% PV, costo 30 vigore, cooldown 12 s.
- Durante il canale: -50% velocità, niente lanci; interrotto da stordimento o da danno sopra soglia.
- Il `rendimento` aumenta la cura.

**Architettura.** Effetto `heal` + channel in `src/combat`; interruzione via silence/stun già modellati.
**Gesti.** Due mani sul petto, tenute 1,5 s (gesto a pressione prolungata).

### 2.4 Colpo nero (critico a tempo)

**Nell'opera.** L'energia viene applicata a una frazione infinitesima di secondo dopo l'impatto fisico, distorcendo lo spazio e moltiplicando il danno (x2,5 sulla forza di un colpo medio: **verificato**, CBR; l'articolo non dice se vale per ogni Colpo nero). Nessuno lo ottiene a comando; dopo una riuscita lo sorcerer entra in uno stato di concentrazione in cui è più facile ripeterlo.

**Interesse.** È l'archetipo della finestra di timing: premia l'abilità, non l'equipaggiamento, e dà momenti memorabili con feedback forte (VFX, rallentatore).

**Regole.**
- Finestra di ±120 ms attorno al contatto: input a tempo = critico x2,5.
- Streak `flow`: ogni riuscita allarga la finestra del 25% per 6 s; un errore azzera.
- Il tentativo a vuoto lascia 0,4 s di recupero (anti-spam).

**Architettura.** `TimingWindow` in `src/combat` a tick fisso (riceve tick di impatto e tick di input: deterministico) + aura `flow`. Il gameplay consuma un intento `strikeConfirm` da `InputFrame`.
**Gesti.** Chiusura rapida del pugno al contatto; con mouse, click a tempo.

### 2.5 Voti vincolanti e restrizione celeste

**Nell'opera.** Un voto è un patto che ti auto-imponi: accetti un limite o un costo e ottieni potenza; più è severo, più rende, e viene applicato dal mondo stesso. La restrizione celeste è il caso estremo, imposto dalla nascita: un personaggio senza energia ma con corpo sovrumano. Sulla possibilità di crearla con un voto le fonti divergono.

**Interesse.** Moltiplicatori scelti dal giocatore con rischio visibile = build e rigiocabilità.

**Regole.**
- Prima del duello si scelgono fino a 2 "patti", ciascuno con premio e prezzo, ad esempio:
  - *Silenzio*: niente barriere/difese attive, +20% danno.
  - *Scadenza*: i tuoi buff durano 8 s, +40% intensità.
  - *Rivelato*: i tuoi cooldown sono visibili all'avversario, -15% costo.
  - *Senza scudo*: nessuna aura difensiva, +30% regen.
- Archetipo "innato": build senza vigore ma con fisico forte (modalità sfida).

**Architettura.** Un patto è un dato in `content/` (via `src/sdk.ts`) con condizione + effetto + aura passiva; il core verifica e applica una penalità automatica (`backlash`) se violato. Stringhe in `i18n.ts`.

### 2.6 Dominio semplice e barriere di base

**Nell'opera.** Verificato (Wikipedia en): il dominio esteso è una tecnica di barriera avanzata che di solito chiude il bersaglio in un'area, potenzia chi lo usa e rende le sue tecniche infallibili. **Non verificato** (conoscenza generale): il "dominio semplice" come piccola area difensiva con durata e usura limitate che neutralizza gli effetti garantiti, e le barriere di occultamento.

**Interesse.** Un counter economico contro attacchi non schivabili rende bilanciabili le abilità forti.

**Regole.**
- Abilità `guscio`: raggio 2 m, durata 3 s, costo 15 vigore; annulla effetti d'area/garantiti ma non i proiettili ordinari; ogni attacco annullato consuma 1 s di durata. Cooldown 20 s.
- Gli effetti "inevitabili" portano un tag `unavoidable`: l'unico counter è il guscio o uscire dall'area.

**Architettura.** Esistono già `ward`/`forceField`: bastano il tag e una regola in `rules.ts`.
**Gesti.** Mani unite a cerchio davanti.

### 2.7 Percezione dell'energia

**Nell'opera.** **Non verificato** (conoscenza generale): gli stregoni avvertono quantità e posizione dell'energia, quindi scovano nemici nascosti, trappole e creature; si può anche sopprimere la propria energia per non farsi notare.

**Interesse.** L'informazione come risorsa: scouting, bluff, stealth.

**Regole.**
- Tenere un gesto 1 s: per 4 s vedi vigore e carica dell'avversario anche dietro ostacoli; costo 8.
- Soppressione (patto): sei invisibile alla percezione.
- Vincolo di progetto: le impostazioni grafiche non tolgono mai vita, mana, aure o carica avversario; la percezione è un'aggiunta (occlusione superata), non l'unica fonte.

**Architettura.** Aura `sense` + sistema UI; i dati sono già nel core. Gesto: V davanti agli occhi.

### 2.8 Fatica ed esaurimento

**Nell'opera.** **Non verificato** (conoscenza generale): l'energia si consuma con tecniche e rinforzo; a secco le difese e la cura crollano e alcune tecniche impongono un periodo di blocco dopo un uso massimo.

**Interesse.** Crea ritmo (scambio → recupero) e rende leggibile chi sta vincendo.

**Regole.**
- Vigore < 20% = "affanno" (-20% velocità di lancio, rinforzo -50%); a 0 = "esaurito" 2 s (niente incantesimi).
- Incantesimi massimali causano "bruciatura": 3–5 s senza quella famiglia.
- Regen doppia dopo 2 s senza lanciare (premia le pause).

**Architettura.** Due aure `affanno` e `bruciatura` con soglie in `rules.ts`.

### 2.9 Gradi come scala di potenza

**Nell'opera.** Stregoni e maledizioni sono classificati per grado (dal 4 al 1, più "speciale"); un grado di differenza si traduce in squadre o in rischio di morte. **Non verificato**: Wikipedia en non presenta i gradi come sistema di classifica (parla solo di stregoni "di alto rango"); resta conoscenza generale.

**Interesse.** Scala chiara per progressione, nemici e difficoltà.

**Regole.**
- Campo `grado` (4..S) che fissa PV, vigore, flusso e slot patto di creature IA e bot di duello.
- Handicap nei duelli: il più debole guadagna +X% vigore, il più forte -Y% regen.

**Architettura.** Tabella in `rules.ts`; le creature IA leggono il grado.

## 3. Come l'hanno trasformato i giochi ufficiali

- **Cursed Clash (2024, brawler 2v2).** Dalle fonti ufficiali: gli attacchi base riempiono barre di energia (fino a tre) invece di infliggere danno diretto, e a barra piena si sblocca l'abilità finale; un secondo indicatore si consuma usando tecniche gravose e a zero fa subire danno, con recupero tramite oggetto. Funziona: una barra unica come motore del ritmo (costruisci poi spendi) e una risorsa di rischio dedicata a una sola abilità forte. Wikipedia en su Cursed Clash conferma solo il formato (2 contro 2, roster base di 16, storia che adatta stagione 1 e film 0) e non cita barre di energia, Colpo nero o tecnica inversa: il dettaglio delle barre resta basato su snippet ufficiali Bandai Namco/Xbox non letti per intero (**non verificato**); Colpo nero e tecnica inversa nel gioco **non trovati**.
- **Phantom Parade (mobile, a turni).** Combattimento a comandi, quattro elementi con triangolo e uno neutro, squadre 4+1, consiglio ricorrente di "rompere" il nemico prima delle abilità forti. **Verificato** (guida BlueStacks): turni, ordine per velocità, triangolo di elementi con giallo neutro, ruoli (attaccanti, difensori, potenziatori, indebolitori, interferenti, guaritori), abilità attive/passive, auto e 2x. **Non descritti** nella guida: risorsa di energia, "rottura" del nemico, Colpo nero, tecnica inversa.
- **Lezione (interpretazione).** I giochi riducono tutto a barre da riempire e finestre di timing ben segnalate; voti e percezione restano narrativi. Manomagia può spingersi oltre grazie al sistema di incantesimi a dati.

## 4. Proposte prioritarie per Manomagia

1. **"Scintilla"** — colpo a tempo: finestra ±120 ms, critico x2,5, stato `flow`. `TimingWindow` deterministico + aura. Alto impatto, costo basso, funziona con click e con chiusura del pugno.
2. **"Vigore"** — seconda risorsa con flusso/rendimento, posture guardia/impeto e soglie di affanno/esaurimento. Profondità tattica nei duelli.
3. **"Patti"** — 1–2 modificatori scelti prima del duello, dati in `content/`, verificati dal core; base per modalità sfida e rigiocabilità.
4. **"Respiro"** — cura a canale interrompibile con gesto a due mani sul petto; evita la pozione gratuita.
5. **"Guscio"** — difesa economica contro attacchi con tag `unavoidable`; rende bilanciabili beam e aree e dà contro-gioco al bot (poi: percezione "Occhio").

## 5. Fonti

Raggiunte via ricerca (anteprime/pagine):
- https://jujutsu-kaisen.fandom.com/wiki/Cursed_Energy (solo anteprima; fetch bloccato)
- https://animehunch.com/cursed-technique-guide-jujutsu-kaisen/
- https://sportskeeda.com/anime/every-reverse-cursed-technique-user-jujutsu-kaisen
- https://www.sportskeeda.com/anime/how-cursed-technique-reversal-works-jujutsu-kaisen-explained
- https://comicbook.com/anime/news/jujutsu-kaisen-black-flash-secret-explained-anime
- https://sportskeeda.com/anime/complete-list-every-black-flash-shown-jujutsu-kaisen-far
- https://www.themarysue.com/tojis-heavenly-restriction-in-jujutsu-kaisen-explained/
- https://sportskeeda.com/anime/what-binding-vow-jujutsu-kaisen-sukuna-s-vow-yuji-explained
- https://fictionhorizon.com/jujutsu-kaisen-what-is-heavenly-restriction-who-has-it/
- https://bandainamcoent.com/news/jujutsu-kaisen-cursed-clash-what-you-need-to-know
- https://news.xbox.com/en-us/2024/02/01/jujutsu-kaisen-cursed-clash
- https://www.pocketgamer.com/jujutsu-kaisen-phantom-parade/gameplay
- https://www.bluestacks.com/blog/game-guides/jujutsu-kaisen-phantom-parade/jkpp-combat-guide-en.html

Limiti (dopo la verifica): restano non verificati il dominio semplice, la percezione, la fatica e i gradi come sistema; verificati il x2,5 del Colpo nero, l'origine dell'energia da emozioni negative, i domini estesi e la restrizione celeste come voto di nascita (Wikipedia en: povera salute in cambio di fisico e energia potenziati, mentre le fonti sul fandom/siti la descrivono senza energia: dettaglio discordante). Tutti i numeri di bilanciamento sono proposte nostre.

Lette direttamente nella verifica: https://en.wikipedia.org/wiki/Jujutsu_Kaisen (solo i primi 100000 caratteri), https://en.wikipedia.org/wiki/Jujutsu_Kaisen:_Cursed_Clash, https://www.bluestacks.com/blog/game-guides/jujutsu-kaisen-phantom-parade/jkpp-combat-guide-en.html, https://www.cbr.com/jujutsu-kaisen-episode-19-itadori-black-flash/, https://comicbook.com/anime/news/jujutsu-kaisen-black-flash-secret-explained-anime. Le altre URL elencate sopra sono solo anteprime di ricerca.
