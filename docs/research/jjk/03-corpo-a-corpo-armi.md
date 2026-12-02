# Corpo a corpo, armi e corpo — ricerca di riferimento (ispirazione: Jujutsu Kaisen)

> Nota di metodo (aggiornata dopo verifica): la wiki fandom non è accessibile (HTTP 402) e non è stata aggirata. Il canon è stato controllato su Wikipedia en (opera e lista personaggi) e i videogiochi su Wikipedia, sito Bandai Namco e una ricerca web. Etichette usate: **[V]** = verificato su una fonte letta (sez. 8); **[M]** = resta dalla memoria, non verificato. Dove un'informazione è incerta è marcata anche "verificare".
>
> Verificato [V]: esistono energia maledetta, tecniche maledette, restrizione celeste (scambio tra salute fisica e potenza fisica/energia), Colpo Nero (Kokusen), strumenti maledetti (una katana dell'anima divisa, una corda nera, un'officina di strumenti), cura con la tecnica inversa (una guaritrice cura gli altri durante gli scontri; altri solo arrestano il sangue), evocazione di oggetti acquistati (affine a un "inventario", ma non identica). Tutto il resto del canon (finestra di tempismo del Colpo Nero, impatto divergente, armi che annullano, maledizione-inventario, dettagli di guardia e stanchezza) è [M]. Ogni sezione separa **Canon** da **Interpretazione/proposta**. Tutto è riformulato; nomi, personaggi e grafica dell'opera non vanno usati: sotto ci sono solo nomi originali.

## 1. Sommario

- Il corpo a corpo dell'opera poggia su un'idea semplice: l'energia rinforza il corpo (colpi, difesa, velocità) e vince chi la gestisce meglio nello scambio. I momenti spettacolari sono ritmici: finestre di tempismo, impatti ritardati, colpi "perfetti" che premiano la lettura dell'avversario.
- Le armi sono quasi sempre "strumenti con una regola": una proprietà speciale (annullare, estendersi, immagazzinare, aggirare una difesa) che obbliga l'avversario a cambiare piano.
- L'archetipo "fisico puro, zero energia" è un patto: perdi la magia, guadagni corpo e velocità, e sfuggi ai sensi magici. Ottimo come classe alternativa e come bot.
- Ferite, cura e stanchezza sono risorse tattiche: la cura è costosa, la perdita di un arto cambia il kit, la stanchezza restringe le opzioni.
- Per Manomagia: il melee deve usare i primitivi esistenti (hitbox come proiettile/esplosione corta, aure per stordimento/DoT, parata direzionale già presente) più due novità nel nucleo `src/combat`: **finestre di tempismo** e **stamina**.
- Con la webcam il pugno reale verso lo schermo è difficile da misurare (la profondità è rumorosa): conviene leggere velocità, accelerazione e crescita apparente della mano, con soglie generose. Il mouse resta il riferimento di bilanciamento.

## 2. Corpo a corpo: meccaniche dell'opera → sistema di gioco

### 2.1 Canon (riassunto)
- **Rinforzo del corpo**: l'energia convogliata su braccia, gambe o pelle aumenta forza e durezza; concentrarla nel punto d'impatto moltiplica il danno ma lascia scoperte altre zone. Si decide *dove* metterla, in tempo reale.
- **Impatto divergente / ritardato**: il colpo fa danno "a due tempi": impatto fisico e, un attimo dopo, una seconda botta di energia. Chi non lo conosce para al momento sbagliato. Idea di gioco: colpo a due battiti.
- **Colpo nero (critico a tempismo)**: se l'energia viene rilasciata in una finestra brevissima dopo il contatto, la potenza è molto superiore alla norma. Chi lo mette a segno entra in uno stato di "flusso" in cui è più facile ripeterlo (verificare). Idea di gioco: critico per abilità, non per probabilità.
- **Guardia con energia**: coprirsi rinforzando le braccia riduce il danno ma non lo annulla; una difesa sbagliata contro un colpo forte lascia aperti.
- **Velocità e mobilità**: scatti, spinte e cambi di direzione con le gambe rinforzate; lo scontro è fatto di approcci e riposizionamenti più che di scambi statici.
- **Ritmo**: aperture create con finte, scatti e tecniche a distanza che fanno spostare il nemico; lettura del comportamento; scambi brevi e decisivi alternati a pause.

### 2.2 Proposta: sistema "Presa & Impatto"
Stato nel nucleo puro e deterministico (`src/combat`): `stamina` (0–100), `guardia` (attiva + angolo), `finestraTempismo` (ms), `combo` (contatore). Costanti in `src/combat/rules.ts`.

| Azione | Mouse/tastiera | Mani (webcam) | Costo | Note |
|---|---|---|---|---|
| Colpo leggero | clic sinistro | spinta rapida del pugno verso lo schermo | 8 stamina | portata ~1,8 m, cooldown breve |
| Colpo pesante | tieni clic e rilascia | pugno chiuso, arretra la mano (carica), poi spinta | 22 | carica visibile (anello); rompe la guardia |
| Guardia | tasto destro (tieni) | avambracci/palmo davanti al volto | drena in base al danno assorbito | riusa la parata direzionale esistente |
| Scatto | Maiusc + direzione | gesto "V" o movimento laterale deciso | 15 | brevi i-frame in partenza |
| Afferra | E | pugno chiuso su oggetto o nemico stordito | 10 | armi (sez. 3) e proiezioni |

**Rilevamento del colpo**
- Mouse: capsula/sfera davanti alla camera attiva per N frame (startup, attivo, recupero); usare `PhysicsAdapter.queryBall`, mai modificare corpi nelle callback Rapier.
- Mani: il gesto produce un intento `MeleeStrike{forza, direzione}` nell'`InputFrame`; il gameplay non vede mai i landmark. Segnali: velocità del polso, crescita di scala della mano (si avvicina alla camera), pugno chiuso. Un colpo valido richiede accelerazione + chiusura entro ~150 ms, con isteresi e pausa minima tra colpi per evitare falsi positivi.
- Aim assist leggero: bersaglio nel cono centrale di 15–20°, perché la mira con le mani è imprecisa.

**Combo**: tre colpi leggeri con finestra di input crescente; il terzo è "a due battiti" (impatto, poi eco dopo 120–180 ms). Si può annullare la combo con uno scatto pagando stamina, oppure chiuderla con un incantesimo (cancel verso cast) se c'è mana.

**Critico a tempismo ("Scintilla")**: dopo il contatto si apre una finestra di ~120 ms, visibile con un lampo sul punto d'impatto e un anello sul mirino. Un secondo input dentro la finestra (secondo clic o seconda spinta) dà ×2,5 e restituisce stamina. Fuori finestra nessuna penalità: premia l'abilità senza punire. Con le mani la finestra sale a ~200 ms per compensare la latenza della camera.

**Stamina**: ogni azione fisica la consuma, recupera a riposo (più lenta in guardia). A zero scatta l'affanno (sez. 5). La barra è sempre visibile in tutti i preset grafici.

**Guardia fisica vs scudo magico**: la guardia fisica riduce il danno (~60%) ma costa stamina; una parata perfetta (alzata entro ~150 ms dall'impatto) azzera il danno e apre la riposta, come lo scudo direzionale già presente: stesse regole, parametri diversi.

## 3. Armi maledette: categorie → proposta

### 3.1 Canon (riassunto)
- **Armi con tecnica propria**: lama o bastone con un effetto incorporato.
- **Armi che annullano**: il loro pregio è invalidare l'effetto di una tecnica al contatto; il nemico deve evitare l'arma o combattere senza tecnica.
- **Catene e strumenti estensibili**: portata variabile, attacchi dall'angolo cieco, richiami.
- **Maledizione-inventario**: una creatura custodisce un arsenale e lo restituisce a comando; cambio arma istantaneo e adattamento al nemico.
- **Strumenti di grado speciale**: pochi, potentissimi, con una regola forte; decidono lo scontro.
- Le armi funzionano anche per chi ha poca o nessuna energia, come moltiplicatore.

### 3.2 Proposta: l'arma come dato (`content/weapons/*.ts`, solo `src/sdk.ts`)
```ts
interface WeaponDef {
  id: string;
  name: { it: string; en: string };
  category: 'blade' | 'blunt' | 'chain' | 'tool';
  reach: number;                 // metri
  attacks: { light: StrikeDef; heavy: StrikeDef; special?: StrikeDef };
  staminaMult: number;
  onHit: EffectRef[];            // primitivi esistenti: aure, explosion, scorch...
  rule?: 'nullify' | 'extend' | 'pierceGuard' | 'absorb';
  summon: 'equip' | 'cast' | 'pickup';
}
```
- **Come si ottiene**: *equip* (slot 1–3), *cast* (incantesimo di evocazione: l'arma appare in mano per N secondi, costa mana) o *pickup* nella sandbox. Con le mani, afferrare con il pugno chiuso un'arma fluttuante la equipaggia; aprire la mano la lascia.
- **Effetti sui primitivi**: `onHit` applica aure (slow, root, stun, DoT) o un'esplosione corta; `nullify` è un hook del nucleo (rimuove l'aura/scudo attivo del bersaglio all'impatto), non logica del contenuto; `extend` aumenta `reach` durante lo swing; `pierceGuard` ignora la riduzione della guardia fisica ma non la parata perfetta.
- **Swing con le mani**: la direzione del polso sceglie l'attacco (orizzontale = fendente, verticale = colpo dall'alto, spinta = affondo). Per armi pesanti conta la velocità di picco, per le leggere la precisione.
- **Arsenale** (idea dall'inventario): un oggetto che permette di cambiare arma con uno swipe laterale, con cooldown di cambio.

## 4. Archetipo "corpo senza energia" e trasformazioni

### Canon
- Una restrizione estrema scambia l'energia con capacità fisiche eccezionali (forza, velocità, sensi, resistenza); chi la ha è quasi invisibile ai sensi magici e si affida alle armi. Il prezzo è la perdita di un'intera categoria di abilità.
- **Modifica del corpo**: alcuni rimodellano corpi (propri o altrui): cambiano forma, aggiungono parti, trasformano; sempre con rischio e costo.

### Proposta
- **Classe "Voto del Corpo"**: mana massimo 0, stamina ×2, velocità +20%, danno fisico maggiore, immune al silenzio; non lancia incantesimi, usa solo armi. Nel duello è la scelta difficile ma "pulita"; il bot può usarla per variare.
- **Forme**: auto-buff a tempo, solo contenuti su primitivi esistenti: *Pelle di Pietra* (armatura, meno velocità), *Braccio Lungo* (più portata), *Muscolo a Scatto* (velocità, ma DoT su sé).
- Interpretazione di design: creature e bot non rilevano a distanza il Voto del Corpo finché non c'è contatto.

## 5. Ferite, cura, stanchezza

### Canon
- Le ferite gravi possono tagliare arti od organi e il combattente continua con un kit ridotto. Esiste una cura con energia inversa (rara, costosa, richiede concentrazione) che richiude le ferite ma non risolve tutto.
- Esaurimento e stanchezza indeboliscono colpi e tecniche; combattere "a secco" è rischioso.

### Proposta
- **Ferite localizzate (solo duello, opzionale)**: a soglie di HP (75/50/25%) può comparire una ferita: *braccio leso* (guardia più debole) o *gamba lesa* (scatto più corto). Sono aure temporanee guaribili, mai permanenti, sempre mostrate nell'UI.
- **Cura**: incantesimo canalizzato, interrotto se colpiti, più lento se ci si muove, cooldown lungo. Variante: durante la cura si è "scoperti" per 3 s (rischio/ricompensa).
- **Affanno**: stamina a 0 per 5 s: −30% velocità, niente colpi pesanti, guardia dimezzata. Mana a zero: un solo cast "disperato" pagato in HP.

## 6. Come l'hanno fatto i videogiochi ufficiali
(Informazioni limitate: Wikipedia, sito Bandai Namco, ricerca web.)
- **Cursed Clash** (2024) [V]: picchiaduro 3D in cui si formano squadre di due; 16 personaggi nel gioco base, altri come contenuti aggiuntivi; storia offline, versus online classificato, cooperativa e battaglia libera. Il sito ufficiale cita azioni cooperative e sincronizzate, tecniche combinate per certe coppie, un'energia che si accumula verso un "Risveglio" a metà scontro, mosse segrete e Espansioni del Dominio (lente da attivare, annullate se si viene interrotti), abilità passive condizionali e un indicatore specifico per un personaggio basato su armi. I critici lo giudicano poco profondo e sbilanciato. Guardia e schivata: le fonti lette non le descrivono, quindi restano ignote [non verificato]. Lezione che resta valida: barre di accumulo, combo semplici, mosse finali interrompibili.
- **Phantom Parade** (mobile, uscita globale 7 nov 2024) [V da ricerca web, fonti promozionali/fan]: RPG a comandi a turni, con squadre fino a quattro personaggi, abilità con attributi elementali a triangolo di vantaggi e equipaggiamento illustrato. Non c'è melee in tempo reale: utile per sinergie e debolezze, non per il corpo a corpo. Il punto sull'"impianto a carte" scritto prima era sbagliato.
- Lezione: gauge che si riempiono per scambi, combo semplici e cancel; la lettura dell'avversario si traduce poco. In Manomagia la profondità deve venire da tempismo e stamina, non da input complicati.

## 7. Proposte prioritarie per Manomagia (top 5)

1. **Presa & Impatto**: pugno leggero/pesante con startup, attivo, recupero e stamina; input mouse e spinta della mano (intento `MeleeStrike`). Base di tutto.
2. **Scintilla**: critico a tempismo (finestra 120–200 ms) con lampo chiaro e rimborso di stamina; adatto a mouse e mani.
3. **Eco**: il terzo colpo ha un secondo impatto ritardato che punisce la guardia mal temporizzata; si contrasta con la parata perfetta già esistente.
4. **Armi come dati**: `WeaponDef` in `content/weapons/` con tre archetipi: *Lama del Vuoto* (annulla un'aura al contatto), *Catena del Pellegrino* (portata variabile), *Guanto Granitico* (colpo pesante che rompe la guardia); ottenibili con equip, cast o afferrando col pugno.
5. **Voto del Corpo + Affanno**: classe senza mana con stamina doppia e stato di affanno a stamina zero; secondo stile di gioco, anche per il bot.

Rischi: la profondità da webcam è rumorosa (assumere latenza ±100 ms, offrire calibrazione e un'opzione "colpo con il mouse"); evitare che il melee renda inutili gli incantesimi; test Vitest con mani sintetiche (`tests/helpers/synthHand.ts`) per ogni gesto nuovo; stringhe UI solo in `i18n.ts`.

## 8. Fonti
Fonti effettivamente lette:
- Wikipedia en, Jujutsu Kaisen (solo i primi ~100k caratteri) — https://en.wikipedia.org/wiki/Jujutsu_Kaisen
- Wikipedia en, lista personaggi (stessa porzione iniziale) — https://en.wikipedia.org/wiki/List_of_Jujutsu_Kaisen_characters
- Wikipedia en, Cursed Clash — https://en.wikipedia.org/wiki/Jujutsu_Kaisen:_Cursed_Clash
- Bandai Namco, "Cursed Clash: What You Need to Know" — https://bandainamcoent.com/news/jujutsu-kaisen-cursed-clash-what-you-need-to-know
- Risultati di ricerca web su Cursed Clash (anteprime) e Phantom Parade (riassunti di recensioni, Steam, guide): solo i riassunti dei risultati, le pagine singole non aperte.
Non accessibile: wiki fandom (HTTP 402), non aggirata; la pagina Wikipedia en di Phantom Parade ha dato 404.
Wikipedia it e siti ufficiali di Phantom Parade non sono stati letti.
