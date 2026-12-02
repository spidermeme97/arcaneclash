// Regole e numeri del combattimento in UN posto (come types.ts di WoC): cambia qui, non nei metodi.

export interface CombatRules {
  /** il mana conta (duello); false = lanci liberi (sandbox, allenamento) */
  mana: boolean;
  /** ricarica globale tra due lanci dello stesso mago (s); 0 = nessuna */
  gcd: number;
}

export const DEFAULT_RULES: CombatRules = { mana: false, gcd: 0 };
export const DUEL_RULES: CombatRules = { mana: true, gcd: 0.2 };

export const MAX_HP = 100;
export const MAX_MANA = 100;
/** mana al secondo a regime */
export const MANA_REGEN = 10;
/**
 * Regola del ritardo (la "five second rule" dei MMO classici, accorciata per un duello veloce):
 * per MANA_REGEN_DELAY secondi dopo una spesa si rigenera solo MANA_REGEN_DELAYED della velocità piena.
 * Chi lancia a raffica resta a secco; chi si ferma un attimo recupera.
 */
export const MANA_REGEN_DELAY = 2;
export const MANA_REGEN_DELAYED = 0.3;

/** Ritorni decrescenti: durata dei controlli ripetuti (1, ½, ¼, poi immune) e finestra di reset. */
export const DR_FACTORS = [1, 0.5, 0.25, 0] as const;
export const DR_RESET_S = 15;

/** Coda di lancio: un lancio negato per ricarica/GCD che sarebbe pronto entro questo tempo parte da solo. */
export const CAST_QUEUE_WINDOW_S = 0.3;

/** Caricamento colpito: ogni colpo diretto toglie questa frazione di carica (pushback). */
export const CHARGE_PUSHBACK = 0.25;
/** sotto questo danno un colpo diretto non disturba il caricamento */
export const PUSHBACK_MIN_DAMAGE = 6;

/** Rallentamento massimo (un rallentamento non diventa mai un blocco: per quello c'è root). */
export const MAX_SLOW = 0.8;

// ───────── creature della sandbox ─────────
/** rabbia persa al secondo (un bufalo colpito una volta si calma in pochi secondi) */
export const CREATURE_ANGER_DECAY = 0.12;
/** quanto dura una fuga (s) */
export const CREATURE_FLEE_S = 3.2;
/** durata massima di una carica (s) e per quanto la carica corregge la mira all'inizio */
export const CREATURE_CHARGE_S = 3.2;
export const CREATURE_CHARGE_AIM_S = 0.6;
/** dopo una carica (andata a segno o no) l'animale si ferma a riprendere fiato (s) */
export const CREATURE_RECOVER_S = 2.2;
/** spinta che una carica dà al giocatore (m/s orizzontale e verticale): niente danno, solo un bel volo */
export const CREATURE_CHARGE_PUSH = 11;
export const CREATURE_CHARGE_LIFT = 5.5;
/** raggio entro cui un animale colpito mette in allarme il branco (m) */
export const CREATURE_HERD_ALARM_R = 16;
/** secondi prima che un animale abbattuto ricompaia */
export const CREATURE_RESPAWN_S = 14;
/** atterrando più veloce di così (m/s verso il basso) una creatura si fa male: tornado e singolarità feriscono così */
export const CREATURE_FALL_SAFE = 6;
/** danno per ogni m/s oltre la soglia */
export const CREATURE_FALL_DAMAGE = 6;
/**
 * Danno di chi viene sballottato da un campo di forza (tornado, singolarità, vento): per ogni m/s di spinta
 * ricevuta. Un tornado pieno fa ~10 danni al secondo a chi ci sta dentro.
 */
export const CREATURE_FIELD_DAMAGE = 0.6;
/** ogni quanto (s) il danno dei campi di forza viene contato (un numero volante ogni tanto, non a ogni passo) */
export const CREATURE_FIELD_TICK_S = 0.35;

// ── modulo A: nemici (aggiungi qui sotto) ──
// Regole comuni a tutti i nemici della sandbox. Ciò che cambia con la difficoltà (reazione, mira, schivata,
// scudo, cadenza, distanza, quanti) è un DATO: i profili in content/enemies/*.ts.
/** secondi a terra prima che il giocatore rinasca */
export const PLAYER_RESPAWN_S = 3;
/** dopo la rinascita il giocatore non può essere colpito per qualche istante (s) */
export const PLAYER_SPAWN_GRACE_S = 1.5;
/** secondi prima che un nemico abbattuto venga sostituito da un altro */
export const ENEMY_RESPAWN_S = 9;
/** distanza dal giocatore dei punti di nascita dei nemici (m) */
export const ENEMY_SPAWN_MIN = 36;
export const ENEMY_SPAWN_MAX = 58;
/** distanza minima tra due nemici alla nascita (m) */
export const ENEMY_SPAWN_SPACING = 8;
/** margine attorno alle impronte delle strutture: lì non si nasce (m) */
export const ENEMY_SPAWN_CLEARANCE = 2.5;
/** oltre questa distanza il nemico non vede il giocatore e pattuglia (m) */
export const ENEMY_SIGHT = 95;
/** gittata massima dei lanci dei nemici (m) */
export const ENEMY_CAST_RANGE = 55;
/** raggio della pattuglia attorno al punto di nascita (m) */
export const ENEMY_PATROL_RADIUS = 10;
/** schivata: durata (s) e velocità dello scarto laterale (m/s) */
export const ENEMY_DODGE_S = 0.45;
export const ENEMY_DODGE_SPEED = 9;
/** scudo alzato in anticipo (intermedio) e scudo a tempo (parata, difficile): quanto resta su (s) */
export const ENEMY_SHIELD_HOLD_S = 1.1;
export const ENEMY_PARRY_HOLD_S = 0.55;
/** la parata a tempo si alza così tanto prima dell'impatto previsto (s) */
export const ENEMY_PARRY_LEAD_S = 0.2;
/** tempo minimo tra due scudi dello stesso nemico (s) */
export const ENEMY_SHIELD_COOLDOWN_S = 3.5;
/** dopo una parata il contrattacco parte entro questo tempo (s) */
export const ENEMY_COUNTER_S = 0.15;
/** ritirata quando è ferito: durata (s), attesa prima della prossima (s), velocità rispetto al passo */
export const ENEMY_RETREAT_S = 3.2;
export const ENEMY_RETREAT_COOLDOWN_S = 12;
export const ENEMY_RETREAT_SPEED = 1.15;
/** mentre carica un lancio il nemico si muove più piano (frazione della velocità) */
export const ENEMY_WINDUP_MOVE = 0.3;
/** ogni quanto (s) cambia lato girando attorno al giocatore */
export const ENEMY_STRAFE_SWITCH_MIN = 1.2;
export const ENEMY_STRAFE_SWITCH_MAX = 2.8;
/** velocità stimata dei proiettili del giocatore, per prevedere quando arrivano (m/s) */
export const ENEMY_THREAT_SPEED = 32;
/** un lancio del giocatore è una minaccia se mira entro questo angolo dal nemico (gradi) */
export const ENEMY_THREAT_CONE_DEG = 14;
/** una reazione arrivata troppo tardi (s dopo l'impatto previsto) non serve più: il nemico la lascia perdere */
export const ENEMY_REACT_LATE_S = 0.2;
/** lancio rimandato se la carica è interrotta (stordito, silenziato) (s) */
export const ENEMY_RETRY_S = 0.6;

/** tattiche dei nemici: portata e ricarica del pugno, danno, distanza massima per aprire il Santuario */
export const ENEMY_MELEE_RANGE = 2.6;
export const ENEMY_MELEE_COOLDOWN_S = 1.2;
export const ENEMY_MELEE_DAMAGE = 9;
export const ENEMY_DOMAIN_RANGE = 18;
export const ENEMY_DOMAIN_THINK_S = 1.5;

// ── modulo B: santuario (aggiungi qui sotto) ──
/** Risonanza (0..1) guadagnata per ogni punto di danno inflitto / subito (non durante il proprio santuario) */
export const DOMAIN_RES_PER_DEALT = 1 / 160;
export const DOMAIN_RES_PER_TAKEN = 1 / 110;
/** raggio (m) e durata (s) della zona del Santuario */
export const DOMAIN_RADIUS = 12;
export const DOMAIN_DURATION_S = 8;
/** esaurimento dopo il Santuario (s, silenzio senza ritorni decrescenti); doppio se si perde lo scontro */
export const DOMAIN_BURNOUT_S = 6;
/** danno base del colpo garantito (× potenza del lancio) */
export const DOMAIN_SURE_HIT_DAMAGE = 9;
/** tra due colpi garantiti dello stesso santuario passano almeno questi secondi (danno al secondo limitato) */
export const DOMAIN_SURE_HIT_GAP_S = 0.35;
/** scontro tra santuari: durata massima (s) prima del verdetto */
export const DOMAIN_CLASH_MAX_S = 4;
/** spinta al secondo della fune per ogni unità di Risonanza residua di vantaggio */
export const DOMAIN_CLASH_RES_DRIFT = 0.8;
/** spinta per ogni lancio durante lo scontro (× potenza) e per ogni punto di danno all'avversario */
export const DOMAIN_CLASH_CAST_PUSH = 0.15;
export const DOMAIN_CLASH_DAMAGE_PUSH = 0.012;
/** Cerchio Minimo: raggio (m), durata (s), ricarica (s, dall'attivazione) e rallentamento di chi lo usa */
export const MINIMAL_CIRCLE_RADIUS = 1.8;
export const MINIMAL_CIRCLE_S = 4;
export const MINIMAL_CIRCLE_COOLDOWN_S = 16;
export const MINIMAL_CIRCLE_SLOW = 0.8;

// ── modulo C: corpo a corpo (aggiungi qui sotto) ──
/** Vigore: seconda risorsa del giocatore (pugni, armi, scatto). */
export const VIGOR_MAX = 100;
/** vigore al secondo a riposo */
export const VIGOR_REGEN = 24;
/** secondi dopo una spesa prima che il vigore torni a salire (chi picchia a raffica resta senza fiato) */
export const VIGOR_REGEN_DELAY = 0.9;
/** sotto questa soglia si entra in "affanno": colpi deboli e lenti */
export const VIGOR_WINDED_ENTER = 15;
/** si esce dall'affanno solo risalendo fin qui (isteresi: niente sfarfallio sulla soglia) */
export const VIGOR_WINDED_EXIT = 35;
/** in affanno: moltiplicatore del danno e dei tempi (carica e recupero) dei colpi */
export const VIGOR_WINDED_DAMAGE = 0.55;
export const VIGOR_WINDED_SLOW = 1.6;
/** costo di uno scatto/scivolata (senza abbastanza vigore lo scatto non parte) */
export const VIGOR_DASH_COST = 18;
/** corsa: vigore speso al secondo mentre si corre (senza fiato non si corre) */
export const VIGOR_SPRINT_PER_S = 9;

/** Combo del corpo a corpo: leggero, leggero, pesante. */
export const MELEE_COMBO = ['light', 'light', 'heavy'] as const;
/** dopo il recupero di un colpo, per quanto (s) il colpo successivo continua la combo */
export const MELEE_CHAIN_S = 0.55;
/** Scintilla: la finestra si apre questo tempo (s) dopo un impatto andato a segno... */
export const SPARK_DELAY_S = 0.2;
/** ...e dura tanto (s): mouse e tastiera, oppure mani (la camera ha più latenza) */
export const SPARK_WINDOW_S = 0.14;
export const SPARK_WINDOW_HANDS_S = 0.2;
/** moltiplicatore del danno del colpo perfetto e vigore restituito */
export const SPARK_MULT = 2.5;
export const SPARK_REFUND = 10;
/** "flusso": dopo una Scintilla la finestra è più larga per qualche secondo */
export const SPARK_FLOW_S = 6;
export const SPARK_FLOW_WIDEN = 1.25;
/** Eco: il terzo colpo della combo colpisce di nuovo dopo questo tempo (s), con questa frazione del danno */
export const ECHO_DELAY_S = 0.16;
export const ECHO_FRACTION = 0.6;
/** Scintilla sugli incantesimi caricati: rilascio entro questo tempo (s) da quando la carica è piena */
export const SPARK_CAST_WINDOW_S = 0.18;

// ── modulo D: segni e classi (aggiungi qui sotto) ──
/** Intonazione: segni (o H tenuto) prima di un lancio = il prossimo lancio è più forte. */
export interface ChantRules {
  /** tempo massimo (s) tra un segno e il successivo (dal rilascio del precedente) */
  signGapS: number;
  /** con 3 segni, tenere l'ultimo così a lungo (s) "sigilla" l'intonazione al livello 3 */
  sealHoldS: number;
  /** un livello pronto e non usato svanisce dopo questi secondi */
  readyS: number;
  /** H tenuto: secondi per raggiungere il livello 1, 2, 3 */
  holdLevelS: readonly [number, number, number];
  /** moltiplicatore della potenza del prossimo lancio per livello 0..3 */
  mult: readonly [number, number, number, number];
}

export const CHANT_RULES: ChantRules = {
  signGapS: 1.6,
  sealHoldS: 0.9,
  readyS: 8,
  holdLevelS: [0.6, 1.3, 2.2],
  mult: [1, 1.2, 1.4, 1.7],
};

/** Classi: limiti dei modificatori (una classe non può rompere il gioco). */
export const CLASS_MAX_HP_MULT = [0.5, 2] as const;
export const CLASS_POWER_MULT = [0.5, 2] as const;
/** rigenerazione massima della vita (punti al secondo) */
export const CLASS_MAX_REGEN = 10;

/** Parata riflessa: moltiplicatore del danno del proiettile rimandato indietro e della sua velocità. */
export const REFLECT_DAMAGE_MULT = 1.5;
export const REFLECT_SPEED_MULT = 1.2;

/** Respiro: canalizzazione che cura spendendo mana; si interrompe se colpiti. */
export interface BreathRules {
  /** secondi prima che la cura parta (raccogliersi) */
  warmupS: number;
  /** vita curata al secondo */
  healPerS: number;
  /** mana speso al secondo (solo dove il mana conta) */
  manaPerS: number;
  /** dopo un colpo: secondi prima di poter respirare di nuovo */
  lockoutS: number;
}

export const BREATH_RULES: BreathRules = { warmupS: 0.6, healPerS: 8, manaPerS: 14, lockoutS: 2.5 };

/** Patti: limiti del guadagno (un patto non può rompere il gioco). */
export const VOW_POWER_MAX = 1.6;
export const VOW_POWER_MIN = 0.7;

/** Reazioni con l'ambiente: soglia di terreno bruciato e numeri delle reazioni. */
export const ENV_SCORCH_MIN = 0.3;
/** fulmine su terreno bruciato: la scarica corre a terra in questo raggio e fa questo danno */
export const ENV_CONDUCT_RADIUS = 4;
export const ENV_CONDUCT_DAMAGE = 6;
/** gelo su terreno bruciato: vapore che spegne la bruciatura in questo raggio (× raggio del gelo) */
export const ENV_STEAM_RADIUS_MULT = 1.2;

// ── grimorio: magie scelte prima della partita ──
/** magie principali (anello interno della ruota, tasti 1-4) */
export const GRIMOIRE_MAIN = 4;
/** magie secondarie (anello esterno, tasti 5-6) */
export const GRIMOIRE_SIDE = 2;
/** punti da spendere: ogni magia costa 1-3, così non si prendono solo le più forti */
export const GRIMOIRE_BUDGET = 10;

// ───────── tutti contro tutti ─────────
export interface FfaRules {
  /** round vinti per vincere la partita */
  roundsToWin: number;
  /** giocatori minimi per partire */
  minPlayers: number;
  /** attesa in sala dopo l'ultimo arrivo, prima che parta da solo (s); a stanza piena si parte subito */
  lobbyS: number;
  countdownS: number;
  /** durata massima di un round (s): allo scadere vince chi ha più vita */
  roundS: number;
  roundEndS: number;
}
export const FFA_RULES: FfaRules = { roundsToWin: 2, minPlayers: 2, lobbyS: 20, countdownS: 3, roundS: 150, roundEndS: 4 };
