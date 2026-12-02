// Modalità Allenamento: una prova guidata per incantesimo, poi una prova finale mista.
// I bersagli hanno debolezze e immunità (kinds.ts); il pannello in alto a sinistra spiega cosa fare,
// sopra ogni bersaglio c'è la sua barra e ogni colpo mostra una scritta ("Immune", "Efficace!").
import * as THREE from 'three';
import type { GameContext } from '../../../game/context';
import { S } from '../../../game/context';
import type { GameMode } from '../modes';
import type { FrameContext } from '../../../kernel/loop';
import type { Hit } from '../../targets';
import type { OrbHandle } from '../../../systems/vfx/effects';
import { h, clear } from '../../../systems/ui/dom';
import { DEFAULT_SHIELD } from '../../shield';
import type { HandSlot } from '../../../systems/input/intents';
import { iconEl } from '../../../systems/ui/icons';
import { loc, t, type I18nKey } from '../../../systems/ui/i18n';
import { ensureWorld } from '../sandbox';
import { KINDS, applyHp, resolveHit, type HitVerdict, type TrainingKind } from './kinds';
import { COURSES, SPELL_LESSONS, isCourseId, stars, type CourseId, type Gate, type Lesson } from './lessons';
import { GATE_COLOR, GATE_HALF, createDummy, createGate, disposeDummy, groundRing } from './dummies';

interface GateState {
  gate: Gate;
  obj: THREE.Group;
  /** direzione di attraversamento (piano xz, unitaria) */
  nx: number;
  nz: number;
  /** da che lato era il giocatore al passo precedente (−1 prima, +1 dopo) */
  side: number;
  done: boolean;
  /** lampeggio rosso dopo un passaggio sbagliato */
  flash: number;
}

interface Dummy {
  id: string;
  kind: TrainingKind;
  obj: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** altezza di riposo da terra (fluttuanti) */
  rest: number;
  ground: number;
  hp: number;
  alive: boolean;
  /** 0 → 1 durante la scomparsa */
  dying: number;
  /** obiettivo raggiunto (zona, sollevato, fiorito) */
  done: boolean;
  phase: number;
  bar: HTMLDivElement;
  fill: HTMLDivElement;
  orb: OrbHandle | null;
  ring: THREE.Mesh | null;
  off: (() => void) | null;
  /** torrette: tempo al prossimo colpo e testa che mira */
  fireT: number;
  head: THREE.Object3D | null;
}

const COMPLETE_DELAY = 2.6;
const HELP_AFTER = 22;
const TURRET_PERIOD = 2.8;
const PUSH_GAIN = 8;
const BURST: Record<string, string> = {
  straw: 'fire-burst', iron: 'sparks', spirit: 'frost-burst', crystal: 'cast-flash', lantern: 'cast-flash', cloth: 'fire-burst',
  magma: 'fire-burst', glacier: 'frost-burst', thorn: 'nature-burst',
};
/** testo del gesto nella lista della prova dei gesti */
/** prefisso dei colpi del corpo a corpo (spellId = "melee-<arma>") */
const MELEE_PREFIX = 'melee-';

const GESTURE_TEXT: Record<string, I18nKey> = {
  thrust: 'train.gestures.thrust',
  sweep: 'train.gestures.sweep',
  pull: 'train.gestures.pull',
  rise: 'train.gestures.rise',
  bow: 'train.gestures.bow',
  clap: 'train.gestures.clap',
  'rune-triangle': 'train.runes.triangle',
  'rune-zigzag': 'train.runes.zigzag',
  'rune-circle': 'train.runes.circle',
  'rune-spiral': 'train.runes.spiral',
  sprint: 'train.moves.sprint',
  dash: 'train.moves.dash',
  slide: 'train.moves.slide',
};
/** secondi di corsa che valgono la voce "Corri" */
const SPRINT_NEEDED = 1.2;

const tmpV = new THREE.Vector3();
const tmpP = new THREE.Vector3();

export class TrainingMode implements GameMode {
  readonly id = 'training';
  private course: CourseId = 'spells';
  private lessons: readonly Lesson[] = SPELL_LESSONS;
  private index = 0;
  // percorso a ostacoli
  private gates: GateState[] = [];
  private lastSlideAt = -99;
  private lastDashAt = -99;
  private lastAirAt = -99;
  private standOffset = 0;
  // rune
  private runeUntil = -1;
  private runeCasts = new Set<string>();
  private lesson: Lesson | null = null;
  private dummies: Dummy[] = [];
  private props: THREE.Object3D[] = [];
  private offs: Array<() => void> = [];
  private playerOff: (() => void) | null = null;
  private time = 0;
  private lessonTime = 0;
  private totalTime = 0;
  private wasted = 0;
  private completeIn = -1;
  private finished = false;
  private helpShown = false;
  private progress = 0;
  private goalCount = 0;
  // prova del Tempo
  private collapsed = false;
  // prove dello Scudo e della Parata
  private turretShots = 0;
  private lastBlock = -1;
  /** parata perfetta riuscita: il prossimo lancio è il contrattacco */
  private parryArmed = false;
  // prova dei gesti
  private gesturesDone = new Set<string>();
  private sprintTime = 0;
  private prevRiposte: ((hand: HandSlot) => void) | null = null;
  private prevGesture: ((gestureId: string, spellId: string, hand: HandSlot) => void) | null = null;
  // interfaccia
  private root = h('div', { class: 'train hidden' });
  private card = h('div', { class: 'train-card' });
  private bars = h('div', { class: 'train-bars' });
  private floats = h('div', { class: 'train-floats' });
  private banner = h('div', { class: 'train-banner' });

  /** consigli aperti sul telefono (la scheda compatta mostra solo titolo e obiettivo) */
  private expanded = false;

  constructor(private game: GameContext) {
    this.root.append(this.bars, this.floats, this.card, this.banner);
    // telefono: tocca la scheda per aprire/chiudere i consigli
    this.card.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      this.toggleExpanded();
    });
  }

  enter(params?: unknown): void {
    const c = (params as { course?: unknown } | undefined)?.course;
    this.course = isCourseId(c) ? c : 'spells';
    this.lessons = COURSES[this.course];
    ensureWorld(this.game, 'training');
    const s = this.game.services;
    s.get(S.targets).clear();
    const spells = s.get(S.spells);
    spells.clear();
    // tutti gli incantesimi del sandbox sono ammessi in allenamento
    spells.mode = 'sandbox';
    spells.casterId = 'local';
    spells.enabled = true;
    s.get(S.hud).show(true);
    this.game.uiRoot.appendChild(this.root);
    this.root.classList.remove('hidden');
    document.documentElement.classList.add('in-training');
    this.offs.push(
      this.game.events.on('spell.cast', (e) => this.onCast(e.spellId, e.casterId, e.point ?? null, e.castId ?? '')),
      this.game.events.on('debris.burst', (e) => this.onDebris(e.count, e.point)),
      this.game.events.on('player.dash', (e) => {
        if (e.slide) this.lastSlideAt = this.time;
        else this.lastDashAt = this.time;
        this.onMove(e.slide ? 'slide' : 'dash');
        if (!e.slide) this.tickItem('dash');
      }),
      // Santuario e Cerchio Minimo del giocatore
      s.get(S.domains).listen((e) => {
        if (e.type === 'domain.activated' && e.id === 'local') this.tickItem('domain');
        else if (e.type === 'circle.started' && e.id === 'local') this.tickItem('minimal-circle');
      }),
    );
    // contrattacco e gesti arrivano come callback: li agganciamo senza togliere i messaggi dell'HUD
    this.prevRiposte = spells.onRiposte;
    this.prevGesture = spells.onGesture;
    spells.onRiposte = (hand) => {
      this.prevRiposte?.(hand);
      this.onRiposte();
    };
    spells.onGesture = (gestureId, spellId, hand) => {
      this.prevGesture?.(gestureId, spellId, hand);
      if (gestureId.startsWith('rune-')) this.runeUntil = this.time + 0.5;
      this.onGesture(gestureId);
    };
    this.totalTime = 0;
    this.wasted = 0;
    this.finished = false;
    this.startLesson(0);
  }

  exit(): void {
    const s = this.game.services;
    this.clearLesson();
    for (const off of this.offs) off();
    this.offs = [];
    const spells = s.get(S.spells);
    spells.onRiposte = this.prevRiposte;
    spells.onGesture = this.prevGesture;
    this.prevRiposte = null;
    this.prevGesture = null;
    spells.clear();
    s.get(S.player).despawn();
    this.root.classList.add('hidden');
    this.root.remove();
    document.documentElement.classList.remove('in-training');
  }

  // ───────────────────────────── lezioni ─────────────────────────────

  private startLesson(i: number): void {
    const s = this.game.services;
    this.clearLesson();
    s.get(S.spells).clear();
    s.get(S.vfx).clear();
    s.get(S.rewind).clear();
    s.get(S.world).resetScene();
    this.index = i;
    this.finished = false;
    const lesson = this.lessons[i]!;
    this.lesson = lesson;
    this.lessonTime = 0;
    this.completeIn = -1;
    this.helpShown = false;
    this.progress = 0;
    this.collapsed = false;
    this.turretShots = 0;
    this.parryArmed = false;
    this.expanded = false;
    this.runeCasts.clear();
    this.runeUntil = -1;
    this.lastSlideAt = this.lastDashAt = this.lastAirAt = -99;
    this.gesturesDone.clear();
    this.sprintTime = 0;
    // prova del Santuario: la Risonanza (che in battaglia si carica facendo e prendendo danno) parte piena
    if (lesson.resonance) s.get(S.domains).ensure('local').resonance = 1;

    const world = s.get(S.world);
    const player = s.get(S.player);
    const [sx, sz] = lesson.stand;
    const [lx, lz] = lesson.look;
    player.spawn(new THREE.Vector3(sx, world.heightAt(sx, sz), sz), Math.atan2(-(lx - sx), -(lz - sz)));
    player.canMove = true;
    // lo Scudo esiste solo nel duello: ogni prova usa una modalità in cui la sua magia è disponibile
    const spells = s.get(S.spells);
    const def = lesson.spell ? this.game.content.spells.get(lesson.spell) : null;
    spells.mode = def && !def.modes.includes('sandbox') ? def.modes[0]! : 'sandbox';
    if (lesson.spell) spells.select(lesson.spell);

    lesson.spawns.forEach((sp, k) => this.spawnDummy(`${lesson.id}-${k}`, sp.kind, sp.at, sp.y ?? 0, sp.delay ?? 0));
    this.decorate(lesson);
    if (lesson.goal.type === 'block' || lesson.goal.type === 'parry' || lesson.goal.type === 'dodge') this.registerPlayer();
    this.standOffset = player.center(tmpV).y - world.heightAt(sx, sz);
    this.goalCount = this.computeGoalCount(lesson);
    this.renderCard();
    this.showBanner(t('train.lesson', { n: i + 1, total: this.lessons.length }), t(lesson.title), 2.4);
    s.get(S.audio).play('magic');
  }

  private computeGoalCount(l: Lesson): number {
    switch (l.goal.type) {
      case 'block':
      case 'parry': return l.goal.count;
      case 'gesture':
      case 'moves': return l.goal.ids.length;
      case 'course': return l.goal.gates.length;
      case 'dodge': return 1;
      case 'rewind': return 2;
      case 'checklist': return l.goal.ids.length;
      default: return this.dummies.length;
    }
  }

  private clearLesson(): void {
    const scene = this.game.services.get(S.render).scene;
    for (const d of this.dummies) this.removeDummy(d);
    this.dummies = [];
    for (const p of this.props) {
      scene.remove(p);
      disposeDummy(p);
    }
    this.props = [];
    for (const g of this.gates) {
      scene.remove(g.obj);
      disposeDummy(g.obj);
    }
    this.gates = [];
    this.playerOff?.();
    this.playerOff = null;
    clear(this.bars);
    clear(this.floats);
  }

  /** Segnali a terra: cerchio d'arrivo del vento, area della torre. */
  private decorate(l: Lesson): void {
    const world = this.game.services.get(S.world);
    const scene = this.game.services.get(S.render).scene;
    const ring = (at: [number, number], r: number, color: string) => {
      const m = groundRing(r, color, 0.22);
      m.position.set(at[0], world.heightAt(at[0], at[1]) + 0.06, at[1]);
      scene.add(m);
      this.props.push(m);
    };
    if (l.goal.type === 'zone') ring(l.goal.at, l.goal.radius, '#8fe3ff');
    if (l.goal.type === 'rewind') ring(l.goal.at, l.goal.radius, '#ffe08a');
    if (l.goal.type === 'dodge') ring(l.goal.at, l.goal.radius, '#7dff9a');
    if (l.goal.type === 'course') {
      let px = l.stand[0];
      let pz = l.stand[1];
      for (const gate of l.goal.gates) {
        const [gx, gz] = gate.at;
        const len = Math.hypot(gx - px, gz - pz) || 1;
        const nx = (gx - px) / len;
        const nz = (gz - pz) / len;
        const obj = createGate(gate.kind);
        obj.position.set(gx, world.heightAt(gx, gz), gz);
        obj.rotation.y = Math.atan2(nx, nz);
        scene.add(obj);
        this.gates.push({ gate, obj, nx, nz, side: -1, done: false, flash: 0 });
        px = gx;
        pz = gz;
      }
    }
  }

  private spawnDummy(id: string, kindId: keyof typeof KINDS, at: [number, number], y: number, delay: number): void {
    const s = this.game.services;
    const kind = KINDS[kindId];
    const world = s.get(S.world);
    const ground = world.heightAt(at[0], at[1]);
    const obj = createDummy(kindId);
    const pos = new THREE.Vector3(at[0], ground + y, at[1]);
    obj.position.copy(pos);
    // tutti guardano verso la pedana del giocatore
    const l = this.lesson!;
    obj.rotation.y = Math.atan2(l.stand[0] - at[0], l.stand[1] - at[1]);
    s.get(S.render).scene.add(obj);
    const fill = h('div', { class: 'train-bar-fill' });
    const bar = h('div', { class: `train-bar ${kind.positional ? 'goal' : ''}` }, h('div', { class: 'train-bar-track' }, fill));
    this.bars.appendChild(bar);
    let orb: OrbHandle | null = null;
    const glow: Partial<Record<string, string>> = { spirit: '#ff8a3c', lantern: '#ffd68a', crystal: '#b48cff', seed: '#7dff7a' };
    // alone luminoso discreto: il modello deve restare visibile dentro
    const glowSize: Partial<Record<string, number>> = { spirit: 0.22, lantern: 0.12, crystal: 0.12, seed: 0.1 };
    if (glow[kindId]) orb = s.get(S.vfx).orb(glow[kindId]!, glowSize[kindId] ?? 0.15, kindId === 'spirit' ? 1.8 : 1.1);
    let ring: THREE.Mesh | null = null;
    if (kindId === 'seed') {
      ring = groundRing(this.lesson!.goal.type === 'bloom' ? this.lesson!.goal.radius : 2, '#7dff7a', 0.14);
      ring.position.set(at[0], ground + 0.05, at[1]);
      s.get(S.render).scene.add(ring);
    }
    const head = kindId === 'turret' ? (obj.getObjectByName('head') ?? null) : null;
    const d: Dummy = {
      id, kind, obj, pos, vel: new THREE.Vector3(), rest: y, ground, hp: kind.hp, alive: true, dying: 0, done: false,
      phase: Math.random() * 6.28, bar, fill, orb, ring, off: null, fireT: TURRET_PERIOD * 0.6 + delay, head,
    };
    // la torretta non si colpisce: registrarla farebbe esplodere i suoi stessi colpi
    if (kindId !== 'turret') d.off = s.get(S.targets).add({
      id,
      authoritative: true,
      radius: kind.radius,
      halfHeight: kind.halfHeight,
      center: (out) => out.copy(d.pos).setY(d.pos.y + (kind.floats ? 0 : kind.halfHeight)),
      warded: () => false,
      onHit: (hit) => this.onDummyHit(d, hit),
      // i campi di forza sono tarati sul mago (pesante): i bersagli leggeri reagiscono di più
      push: kind.pushable ? (dv) => d.vel.addScaledVector(dv, PUSH_GAIN) : undefined,
    });
    this.dummies.push(d);
  }

  private removeDummy(d: Dummy): void {
    const scene = this.game.services.get(S.render).scene;
    d.off?.();
    d.off = null;
    d.orb?.dispose();
    d.orb = null;
    scene.remove(d.obj);
    disposeDummy(d.obj);
    if (d.ring) {
      scene.remove(d.ring);
      disposeDummy(d.ring);
      d.ring = null;
    }
    d.bar.remove();
  }

  /** Il giocatore come bersaglio: solo nella prova dello Scudo (la torretta gli spara). */
  private registerPlayer(): void {
    const s = this.game.services;
    const player = s.get(S.player);
    const spells = s.get(S.spells);
    const shield = s.get(S.shield);
    this.playerOff = s.get(S.targets).add({
      id: 'local',
      authoritative: true,
      radius: 0.45,
      halfHeight: 0.9,
      center: (out) => player.center(out),
      warded: () => {
        const on = spells.isWarded('local');
        if (on) this.countBlock();
        return on;
      },
      shieldBlocks: (v) => shield.blocks(v),
      onShieldHit: (hit, splash) => this.shieldHit(hit, splash),
      onHit: () => this.playerHit(),
      push: (dv) => player.knockback(dv),
    });
  }

  /** Colpo preso sullo scudo: stamina, parata perfetta (che apre il contrattacco) e conteggio. */
  private shieldHit(hit: Hit, splash: boolean): void {
    const s = this.game.services;
    const shield = s.get(S.shield);
    const player = s.get(S.player);
    const res = shield.absorb(splash ? hit.damage / DEFAULT_SHIELD.splashThrough : hit.damage);
    player.shieldHit(res.perfect);
    this.game.events.emit('shield.blocked', { perfect: res.perfect, broke: res.broke });
    if (hit.knockback.lengthSq() > 0) player.knockback(hit.knockback);
    const goal = this.lesson?.goal.type;
    if (goal === 'parry') {
      if (this.time - this.lastBlock < 0.5) return;
      this.lastBlock = this.time;
      const p = player.center(tmpV);
      if (res.perfect) {
        this.parryArmed = true;
        s.get(S.hud).message(t('shield.perfect'), 700);
        s.get(S.audio).play('ui-confirm', { volume: 0.8 });
        this.floatText(t('train.parry.now'), p.setY(p.y + 0.6), 'good');
      } else {
        this.floatText(t('train.parry.early'), p.setY(p.y + 0.6), 'ok');
        this.showHelp();
      }
      return;
    }
    if (res.perfect) s.get(S.hud).message(t('shield.perfect'), 700);
    this.countBlock();
  }

  private onRiposte(): void {
    if (this.lesson?.goal.type !== 'parry' || !this.parryArmed) return;
    this.parryArmed = false;
    this.progress++;
    const p = this.game.services.get(S.player).center(tmpV);
    this.floatText(t('train.parry.riposte'), p.setY(p.y + 0.8), 'good');
    this.renderCard();
  }

  /** Questa voce si può fare solo lanciando la magia? (niente webcam; le rune col touch si disegnano davvero) */
  private gestureFallback(id: string): boolean {
    if (this.game.services.get(S.input).frame.aimSource === 'hands') return false;
    // Arco e Battito esistono solo come gesto (mani o touch): niente scorciatoia da tastiera
    if (this.spellFor(id)?.gestureOnly) return false;
    return !(id.startsWith('rune-') && document.documentElement.classList.contains('touch-on'));
  }

  private spellFor(id: string) {
    for (const d of this.game.content.spells.list()) if (d.gesture?.id === id || (d.rune && `rune-${d.rune}` === id)) return d;
    return null;
  }

  private onMove(id: 'sprint' | 'dash' | 'slide'): void {
    const l = this.lesson;
    if (!l || l.goal.type !== 'moves' || !l.goal.ids.includes(id)) return;
    this.tick(id);
  }

  private onGesture(id: string): void {
    const l = this.lesson;
    if (!l || l.goal.type !== 'gesture' || !l.goal.ids.includes(id)) return;
    this.tick(id);
  }

  /** Spunta una voce della lista delle arti del combattimento, se questa prova ce l'ha. */
  private tickItem(id: string): void {
    const l = this.lesson;
    if (!l || l.goal.type !== 'checklist' || !l.goal.ids.includes(id)) return;
    this.tick(id);
  }

  /** Spunta la prossima voce numerata ancora da fare (es. "spark-1", poi "spark-2"). */
  private tickNext(prefix: string): void {
    const l = this.lesson;
    if (!l || l.goal.type !== 'checklist') return;
    for (const id of l.goal.ids) {
      if (id.startsWith(`${prefix}-`) && !this.gesturesDone.has(id)) {
        this.tick(id);
        return;
      }
    }
  }

  /** Una voce della lista (gesto, runa, movimento, arte del combattimento) è fatta. */
  private tick(id: string): void {
    if (this.gesturesDone.has(id)) return;
    this.gesturesDone.add(id);
    this.progress++;
    const p = this.game.services.get(S.player).center(tmpV);
    const label = GESTURE_TEXT[id] ?? (this.lesson?.goal.type === 'checklist' ? (`train.ar.item.${id}` as I18nKey) : 'train.blocked');
    this.floatText(t(label), p.setY(p.y + 0.9), 'good');
    this.game.services.get(S.audio).play('ui-confirm', { pitch: 1.2 });
    this.renderCard();
  }

  private countBlock(): void {
    // lo stesso colpo può interrogare lo scudo più volte: conta al massimo un blocco ogni mezzo secondo
    if (this.time - this.lastBlock < 0.5) return;
    this.lastBlock = this.time;
    this.progress++;
    const p = this.game.services.get(S.player).center(tmpV);
    this.floatText(t('train.blocked'), p.setY(p.y + 0.6), 'good');
    this.renderCard();
  }

  private playerHit(): void {
    const s = this.game.services;
    if (this.lesson?.goal.type === 'dodge') {
      // colpito: si riparte dall'inizio della corsia
      s.get(S.render).hurt(0.5);
      s.get(S.audio).play('hurt');
      this.game.events.emit('toast', { text: t('train.dodge.hit'), kind: 'warn', ms: 1800 });
      const [sx, sz] = this.lesson.stand;
      const [lx, lz] = this.lesson.look;
      const world = s.get(S.world);
      s.get(S.player).spawn(new THREE.Vector3(sx, world.heightAt(sx, sz), sz), Math.atan2(-(lx - sx), -(lz - sz)));
      return;
    }
    s.get(S.render).hurt(0.5);
    s.get(S.audio).play('hurt');
    s.get(S.player).addTrauma(0.4);
    if (this.progress > 0) this.game.events.emit('toast', { text: t('train.ouch'), kind: 'warn', ms: 2200 });
    this.progress = 0;
    this.renderCard();
  }

  // ───────────────────────────── colpi ─────────────────────────────

  private onDummyHit(d: Dummy, hit: Hit): void {
    if (!d.alive || d.kind.positional) return;
    if (this.lesson?.goal.type === 'checklist') {
      this.onChecklistHit(d, hit);
      return;
    }
    // prove delle rune: con mani o touch vale solo il colpo partito da una runa disegnata
    if (this.lesson?.rune && this.runesPossible() && !this.runeCasts.has(hit.castId)) {
      const at = tmpP.copy(d.pos).setY(d.pos.y + (d.kind.floats ? 0.6 : d.kind.halfHeight * 2 + 0.3));
      this.floatText(t('train.useRune'), at, 'bad');
      this.showHelp();
      return;
    }
    const r = resolveHit(d.kind, hit.spellId, hit.damage);
    d.hp = applyHp(d.kind, d.hp, r);
    const at = tmpP.copy(d.pos).setY(d.pos.y + (d.kind.floats ? 0.6 : d.kind.halfHeight * 2 + 0.3));
    const label: Record<HitVerdict, string> = {
      weak: t('train.weak'),
      normal: `−${Math.round(-r.delta)}`,
      immune: t('train.immune'),
      heal: t('train.heal'),
      prime: t('train.primed'),
    };
    const tone = r.verdict === 'weak' ? 'good' : r.verdict === 'normal' || r.verdict === 'prime' ? 'ok' : 'bad';
    this.floatText(label[r.verdict], at, tone);
    if (r.verdict === 'immune' || r.verdict === 'heal') {
      this.wasted++;
      this.showHelp();
      this.game.services.get(S.audio).play('ui-tick', { pitch: 0.6 });
    }
    d.obj.scale.setScalar(r.verdict === 'immune' ? 0.96 : 0.9);
    if (d.hp <= 0) this.kill(d);
  }

  /**
   * Prove delle arti del combattimento: il fantoccio incassa senza rompersi (si prova quanto si vuole)
   * e ogni colpo spunta le voci che dimostra: pugno, Eco, Scintilla, arma usata, colpo garantito.
   */
  private onChecklistHit(d: Dummy, hit: Hit): void {
    const at = tmpP.copy(d.pos).setY(d.pos.y + d.kind.halfHeight * 2 + 0.3);
    this.floatText(hit.crit ? `✦ ${Math.round(hit.damage)}` : `−${Math.round(hit.damage)}`, at, hit.crit ? 'good' : 'ok');
    d.obj.scale.setScalar(0.9);
    if (hit.spellId.startsWith(MELEE_PREFIX)) {
      this.tickItem('strike');
      if (hit.castId.endsWith('-eco')) this.tickItem('echo');
      if (hit.crit) this.tickNext('spark');
      this.tickItem(`weapon-${hit.spellId.slice(MELEE_PREFIX.length)}`);
    } else if (hit.spellId === 'domain') {
      this.tickNext('sure-hit');
    }
  }

  private kill(d: Dummy): void {
    if (!d.alive) return;
    const s = this.game.services;
    d.alive = false;
    d.off?.();
    d.off = null;
    const c = tmpV.copy(d.pos).setY(d.pos.y + (d.kind.floats ? 0 : d.kind.halfHeight));
    s.get(S.vfx).burst(BURST[d.kind.id] ?? 'cast-flash', c, { count: 2 });
    s.get(S.vfx).burst('smoke', c);
    s.get(S.vfx).flashLight(c, '#ffd27a', 30, 8, 0.4);
    s.get(S.audio).play('boom-small', { position: c });
    this.progress++;
    this.renderCard();
  }

  private achieve(d: Dummy, text: string): void {
    if (d.done) return;
    d.done = true;
    const s = this.game.services;
    const c = tmpV.copy(d.pos).setY(d.pos.y + 0.8);
    this.floatText(text, c, 'good');
    s.get(S.vfx).burst(d.kind.id === 'seed' ? 'nature-burst' : 'cast-flash', c, { count: 1.5 });
    s.get(S.audio).play(d.kind.id === 'seed' ? 'grow' : 'ui-confirm', { position: c });
    if (d.kind.id === 'seed') {
      (d.ring!.material as THREE.MeshBasicMaterial).color.set('#ffe08a');
      d.obj.scale.setScalar(1.6);
    } else {
      d.alive = false;
      d.off?.();
      d.off = null;
    }
    this.progress++;
    this.renderCard();
  }

  /** Rune disegnabili? (mani o touch); con mouse e tastiera le prove delle rune accettano i lanci normali. */
  private runesPossible(): boolean {
    return this.game.services.get(S.input).frame.aimSource === 'hands' || document.documentElement.classList.contains('touch-on');
  }

  private onCast(spellId: string, casterId: string, point: [number, number, number] | null, castId: string): void {
    const l = this.lesson;
    if (!l || casterId !== 'local') return;
    // Intonazione: la potenza del lancio è già decisa quando arriva l'evento
    if (l.goal.type === 'checklist' && castId) {
      const power = this.game.services.get(S.combat).powerOf(castId);
      if (power >= 1.15) this.tickItem('chant');
      if (power >= 1.35) this.tickItem('chant-strong');
    }
    if (castId && this.time <= this.runeUntil) {
      this.runeCasts.add(castId);
      this.runeUntil = -1;
    }
    if (l.spell && spellId !== l.spell && !spellId.startsWith('combo-') && this.completeIn < 0 && l.goal.type !== 'rewind' && !this.runeCasts.has(castId)) {
      const sp = this.game.content.spells.get(l.spell);
      if (sp) this.game.events.emit('toast', { text: t('train.wrongSpell', { spell: loc(sp.name), key: this.keyOf(sp.id) }), kind: 'warn', ms: 2600 });
    }
    if (l.goal.type === 'bloom' && spellId === l.goal.spell && point) {
      for (const d of this.dummies) {
        if (d.done) continue;
        if (Math.hypot(d.pos.x - point[0], d.pos.z - point[2]) <= l.goal.radius) this.achieve(d, t('train.bloomed'));
      }
    }
    // senza webcam i gesti non esistono: vale lanciare la magia collegata (le rune sul telefono si disegnano col dito)
    if (l.goal.type === 'gesture' && this.gestureFallback(l.goal.ids[0] ?? '')) {
      const def = this.game.content.spells.get(spellId);
      for (const id of l.goal.ids) if (def && (def.gesture?.id === id || (def.rune && `rune-${def.rune}` === id))) this.onGesture(id);
    }
    if (l.goal.type === 'rewind' && spellId === 'time' && this.collapsed && this.progress < 2) {
      this.progress = 2;
      this.renderCard();
    }
  }

  private onDebris(count: number, p: [number, number, number]): void {
    const l = this.lesson;
    if (!l || l.goal.type !== 'rewind' || this.collapsed || count < 6) return;
    if (Math.hypot(p[0] - l.goal.at[0], p[2] - l.goal.at[1]) > l.goal.radius + 4) return;
    this.collapsed = true;
    this.progress = 1;
    this.game.events.emit('toast', { text: t('train.collapsed'), ms: 2600 });
    this.renderCard();
  }

  // ───────────────────────────── ciclo ─────────────────────────────

  fixedUpdate(dt: number): void {
    for (const d of this.dummies) {
      if (!d.alive || !d.kind.pushable) continue;
      const k = d.kind;
      // fluttuanti: molla verso l'altezza di riposo; gli altri cadono
      if (k.floats) d.vel.y += (d.ground + d.rest - d.pos.y) * 6 * dt - d.vel.y * 2.5 * dt;
      else d.vel.y -= 14 * dt;
      const drag = Math.exp(-(k.floats ? 1.1 : 2.0) * dt);
      d.vel.x *= drag;
      d.vel.z *= drag;
      d.pos.addScaledVector(d.vel, dt);
      // terreno e confini della radura
      const g = this.game.services.get(S.world).heightAt(d.pos.x, d.pos.z);
      d.ground = g;
      if (d.pos.y < g) {
        d.pos.y = g;
        if (d.vel.y < 0) d.vel.y *= -0.2;
        d.vel.x *= 0.85;
        d.vel.z *= 0.85;
      }
      const r = Math.hypot(d.pos.x, d.pos.z);
      if (r > 40) d.pos.multiplyScalar(40 / r);
    }
  }

  update(ctx: FrameContext): void {
    const dt = ctx.dt;
    this.time += ctx.realDt;
    const s = this.game.services;
    const player = s.get(S.player);
    for (const e of s.get(S.input).frame.events) {
      if (e.type === 'reset') {
        if (this.finished) {
          this.totalTime = 0;
          this.wasted = 0;
          this.startLesson(0);
        } else this.startLesson(this.index);
        return;
      }
      if (e.type === 'teleport' && !this.finished) {
        this.next();
        return;
      }
      if (e.type === 'view') player.toggleView();
    }
    if (this.finished) return;
    if (player.fellOut) this.startLesson(this.index);

    this.lessonTime += dt;
    if (this.completeIn < 0) this.totalTime += dt;
    if (!this.helpShown && this.lessonTime > HELP_AFTER) this.showHelp();

    const goalType = this.lesson?.goal.type;
    if (goalType === 'course' || goalType === 'dodge') this.updateCourse(dt);
    if (this.lesson?.goal.type === 'moves') {
      const f = s.get(S.input).frame;
      if (f.sprint && Math.hypot(f.move.x, f.move.z) > 0.5) {
        this.sprintTime += dt;
        if (this.sprintTime >= SPRINT_NEEDED) this.onMove('sprint');
      }
    }
    this.animate(dt);
    this.checkGoals();
    this.layoutOverlay();

    if (this.completeIn < 0 && this.progress >= this.goalCount && this.goalCount > 0) {
      this.completeIn = COMPLETE_DELAY;
      this.showBanner(t('train.done'), t('train.next'), COMPLETE_DELAY);
      s.get(S.audio).play('ui-confirm');
      s.get(S.render).flash(0.25, '#ffe9b0');
    }
    if (this.completeIn >= 0) {
      this.completeIn -= dt;
      if (this.completeIn < 0) this.next();
    }
  }

  /** Percorso: chi attraversa la porta attiva, e se lo fa col movimento giusto. Dodge: arrivo nel cerchio. */
  private updateCourse(dt: number): void {
    const l = this.lesson!;
    const s = this.game.services;
    const player = s.get(S.player);
    if (!player.spawned) return;
    const p = player.center(tmpV);
    const ground = s.get(S.world).heightAt(p.x, p.z);
    if (p.y - ground - this.standOffset > 0.3) this.lastAirAt = this.time;
    if (l.goal.type === 'dodge') {
      if (this.progress < 1 && Math.hypot(p.x - l.goal.at[0], p.z - l.goal.at[1]) < l.goal.radius) {
        this.progress = 1;
        this.floatText(t('train.dodge.safe'), p.setY(p.y + 0.8), 'good');
        this.renderCard();
      }
      return;
    }
    let active: GateState | null = null;
    for (const g of this.gates) if (!g.done && !active) active = g;
    for (const g of this.gates) {
      g.flash = Math.max(0, g.flash - dt * 2.5);
      const veil = g.obj.getObjectByName('glow') as THREE.Mesh | undefined;
      const m = veil?.material as THREE.MeshBasicMaterial | undefined;
      if (m) {
        if (g.done) m.opacity = 0.05;
        else if (g === active) m.opacity = 0.28 + Math.sin(this.time * 5) * 0.12 + g.flash * 0.5;
        else m.opacity = 0.07;
        m.color.set(g.flash > 0.05 ? '#ff4a3a' : g.done ? '#7dff9a' : GATE_COLOR[g.gate.kind]);
      }
    }
    if (!active) return;
    const [gx, gz] = active.gate.at;
    const along = (p.x - gx) * active.nx + (p.z - gz) * active.nz;
    const across = (p.x - gx) * -active.nz + (p.z - gz) * active.nx;
    const side = along >= 0 ? 1 : -1;
    if (active.side < 0 && side > 0 && Math.abs(across) < GATE_HALF) {
      const kind = active.gate.kind;
      const ok =
        kind === 'run' ||
        (kind === 'slide' && this.time - this.lastSlideAt < 0.9) ||
        (kind === 'jump' && this.time - this.lastAirAt < 0.3) ||
        (kind === 'dash' && this.time - Math.max(this.lastDashAt, this.lastSlideAt) < 0.8);
      const at = tmpP.set(gx, ground + 2.2, gz);
      if (ok) {
        active.done = true;
        this.progress++;
        this.floatText(t('train.gate.ok'), at, 'good');
        s.get(S.audio).play('ui-confirm', { pitch: 1 + this.progress * 0.06 });
        s.get(S.vfx).burst('cast-flash', at, { count: 1 });
        active.obj.traverse((o) => {
          if (o.name === 'lit') ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).emissive.set('#7dff9a');
        });
        this.renderCard();
      } else {
        active.flash = 1;
        this.floatText(t(`train.gate.need.${kind}` as I18nKey), at, 'bad');
        s.get(S.audio).play('ui-tick', { pitch: 0.6 });
        this.showHelp();
      }
    }
    active.side = side;
  }

  private next(): void {
    if (this.index + 1 < this.lessons.length) this.startLesson(this.index + 1);
    else this.finish();
  }

  private finish(): void {
    this.clearLesson();
    this.finished = true;
    this.lesson = null;
    const n = stars(this.totalTime, this.wasted, this.lessons.length);
    const mm = Math.floor(this.totalTime / 60);
    const ss = String(Math.floor(this.totalTime % 60)).padStart(2, '0');
    clear(this.card);
    this.card.classList.add('hidden');
    this.banner.className = 'train-banner show final';
    clear(this.banner);
    this.banner.append(
      h('div', { class: 'train-stars' }, ...[1, 2, 3].map((i) => iconEl('star', '', i <= n ? 'on' : ''))),
      h('div', { class: 'train-banner-title' }, t(`train.complete.${this.course}` as I18nKey)),
      h('div', { class: 'train-banner-sub' }, t('train.complete.body', { time: `${mm}:${ss}`, wasted: this.wasted })),
      h('div', { class: 'train-banner-hint' }, t('train.complete.again')),
    );
    this.game.services.get(S.audio).play('ui-confirm');
  }

  private animate(dt: number): void {
    const s = this.game.services;
    const player = s.get(S.player);
    for (const d of this.dummies) {
      d.phase += dt;
      // ritorno elastico dopo il "sussulto" del colpo
      const sc = d.obj.scale.x + (1 - d.obj.scale.x) * Math.min(1, dt * 10);
      if (!d.alive && !d.kind.positional) {
        d.dying = Math.min(1, d.dying + dt * 3);
        d.obj.scale.setScalar(Math.max(0.001, 1 - d.dying));
        d.orb?.setScale(Math.max(0.001, 1 - d.dying));
        if (d.dying >= 1) d.obj.visible = false;
      } else if (!(d.kind.id === 'seed' && d.done)) d.obj.scale.setScalar(sc);
      let bob = 0;
      if (d.kind.floats && d.alive) bob = Math.sin(d.phase * 2.2) * 0.12;
      d.obj.position.set(d.pos.x, d.pos.y + bob, d.pos.z);
      if (d.kind.id === 'crystal' || d.kind.id === 'spirit') d.obj.rotation.y += dt * 1.4;
      if (d.kind.id === 'spirit') {
        d.obj.children.forEach((c) => {
          if (!c.name.startsWith('orbit-')) return;
          const k = Number(c.name.slice(6));
          const a = d.phase * 3 + k * 1.57;
          c.position.set(Math.cos(a) * 0.5, Math.sin(a * 1.3) * 0.15, Math.sin(a) * 0.5);
        });
        if (d.alive && Math.random() < dt * 14) s.get(S.vfx).burst('fire-trail', d.obj.position);
      }
      if (d.kind.id === 'cloth' && d.alive) d.obj.rotation.y += d.vel.length() * dt * 0.6;
      d.orb?.setPosition(tmpV.copy(d.obj.position).setY(d.obj.position.y + (d.kind.id === 'seed' ? 0.15 : 0)));
      if (d.ring) (d.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(this.time * 3 + d.phase) * 0.3;
    }
    for (const p of this.props) {
      const m = (p as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m?.opacity !== undefined) m.opacity = 0.6 + Math.sin(this.time * 2.5) * 0.25;
    }
    // torrette: guardano il giocatore e sparano a intervalli, con l'occhio che si accende prima del colpo
    const goal = this.lesson?.goal.type;
    if ((goal === 'block' || goal === 'parry' || goal === 'dodge') && player.spawned) {
      const period = goal === 'parry' ? TURRET_PERIOD + 0.6 : goal === 'dodge' ? 1.5 : TURRET_PERIOD;
      let turrets = 0;
      for (const d of this.dummies) if (d.head) turrets++;
      for (const turret of this.dummies) {
        const head = turret.head;
        if (!head) continue;
        const target = player.center(tmpV);
        const world = head.getWorldPosition(tmpP);
        turret.obj.rotation.y = Math.atan2(target.x - world.x, target.z - world.z);
        turret.fireT -= dt;
        const warn = turret.fireT < 0.7;
        head.scale.setScalar(warn ? 1 + Math.sin(this.time * 30) * 0.05 + 0.08 : 1);
        if (turret.fireT <= 0) {
          // con più torrette si alternano: ognuna spara ogni `period × numero`
          turret.fireT = period * Math.max(1, turrets * 0.75);
          this.fireTurret(world, target);
        }
      }
    }
  }

  private fireTurret(from: THREE.Vector3, to: THREE.Vector3): void {
    const origin = from.clone();
    const dir = to.clone().sub(origin);
    // un po' di parabola compensata: mira leggermente sopra
    dir.y += dir.length() * 0.04;
    dir.normalize();
    origin.addScaledVector(dir, 0.8);
    this.game.services.get(S.spells).castRemote({
      castId: `turret-${++this.turretShots}-${Math.round(this.time * 1000)}`,
      spellId: 'fireball',
      casterId: 'turret',
      charge: 0.25,
      origin: [origin.x, origin.y, origin.z],
      dir: [dir.x, dir.y, dir.z],
      point: null,
    });
  }

  private checkGoals(): void {
    const l = this.lesson;
    if (!l) return;
    const goal = l.goal;
    for (const d of this.dummies) {
      if (d.done || !d.alive) continue;
      if (goal.type === 'zone' && Math.hypot(d.pos.x - goal.at[0], d.pos.z - goal.at[1]) < goal.radius) {
        this.achieve(d, t('train.inZone'));
        // la lanterna si ferma dentro il cerchio
        d.vel.set(0, 0, 0);
      } else if (goal.type === 'lift' && d.pos.y - this.game.services.get(S.world).heightAt(d.pos.x, d.pos.z) > goal.height) {
        this.achieve(d, t('train.lifted'));
      }
    }
  }

  // ───────────────────────────── interfaccia ─────────────────────────────

  private renderCard(): void {
    const l = this.lesson;
    if (!l) return;
    this.card.classList.remove('hidden');
    clear(this.card);
    const spells = this.game.content.spells;
    const sp = l.spell ? spells.get(l.spell) : null;
    const combo = l.combo ? spells.get(l.combo) : null;
    let chip: HTMLElement;
    if (sp && l.rune && sp.rune) {
      chip = h('div', { class: 'train-chip' }, iconEl(sp.id, sp.icon), h('span', {}, t('train.drawRune', { rune: t(`train.runes.${sp.rune}` as I18nKey), spell: loc(sp.name) })));
      chip.style.setProperty('--c', sp.color);
    } else if (sp) {
      chip = h('div', { class: 'train-chip' }, iconEl(sp.id, sp.icon), h('span', {}, `${t('train.use')} ${loc(sp.name)}`), h('kbd', {}, String(this.keyOf(sp.id))));
      chip.style.setProperty('--c', sp.color);
    } else if (combo?.combo) {
      // combo: primo incantesimo → secondo, ognuno col suo tasto
      const part = (id: string) => {
        const d = spells.get(id);
        return d ? h('span', { class: 'train-combo-part' }, iconEl(d.id, d.icon), loc(d.name), h('kbd', {}, String(this.keyOf(d.id)))) : h('span', {});
      };
      chip = h('div', { class: 'train-chip combo' }, part(combo.combo.first), h('span', { class: 'train-combo-arrow' }, '→'), part(combo.combo.then));
      chip.style.setProperty('--c', combo.color);
    } else if (l.control) {
      chip = h('div', { class: 'train-chip control' }, h('span', {}, t(l.control)));
    } else chip = h('div', { class: 'train-chip free' }, h('span', {}, t('train.free')));
    const extra: HTMLElement[] = [];
    if (l.rune && !this.runesPossible()) extra.push(h('div', { class: 'train-note' }, t('train.runes.nocam')));
    if (l.goal.type === 'checklist') {
      // ogni voce con le istruzioni del modo in cui stai giocando (tastiera o webcam)
      const how = this.game.settings.get().inputMode === 'hands' ? 'hands' : 'kbm';
      const list = h('ul', { class: 'train-list' });
      for (const id of l.goal.ids) {
        list.appendChild(
          h('li', { class: this.gesturesDone.has(id) ? 'on' : '' },
            h('b', {}, t(`train.ar.item.${id}` as I18nKey)),
            h('span', {}, t(`train.ar.item.${id}.${how}` as I18nKey)),
            h('em', {}),
          ),
        );
      }
      extra.push(list);
    }
    if (l.goal.type === 'gesture' || l.goal.type === 'moves') {
      const list = h('ul', { class: 'train-list' });
      const touch = document.documentElement.classList.contains('touch-on');
      let fallback = false;
      for (const id of l.goal.ids) {
        const def = l.goal.type === 'gesture' && !id.startsWith('rune-') ? this.spellFor(id) : null;
        const fb = l.goal.type === 'gesture' && this.gestureFallback(id);
        fallback ||= fb;
        const how = l.goal.type === 'moves' ? `train.moves.${id}.${touch ? 'touch' : 'how'}` : id.startsWith('rune-') ? `train.runes.${id.slice(5)}.how` : `train.gestures.${id}.how`;
        list.appendChild(
          h('li', { class: this.gesturesDone.has(id) ? 'on' : '' },
            h('b', {}, t(GESTURE_TEXT[id] ?? 'train.free')),
            h('span', {}, t(how as I18nKey)),
            def ? h('em', {}, `${loc(def.name)}${fb && !touch ? ` · ${this.keyOf(def.id)}` : ''}`) : h('em', {}),
          ),
        );
      }
      extra.push(list);
      if (fallback) extra.push(h('div', { class: 'train-note' }, t('train.gestures.nocam')));
      else if (l.id === 'runes' && touch) extra.push(h('div', { class: 'train-note' }, t('train.runes.touch')));
    }
    const pips = h('div', { class: 'train-pips' });
    for (let i = 0; i < this.goalCount; i++) pips.appendChild(h('span', { class: i < this.progress ? 'on' : '' }));
    const iconBtn = (icon: string, label: I18nKey, fn: () => void, cls = '') =>
      h('button', { class: `train-ibtn ${cls}`, 'aria-label': t(label), title: t(label), onclick: (e: Event) => { e.stopPropagation(); fn(); } }, iconEl(icon, ''));
    // intestazione: sempre visibile (sul telefono è una barra compatta in alto)
    const head = h('div', { class: 'train-head' },
      h('div', { class: 'train-num' }, h('b', {}, String(this.index + 1)), h('span', {}, `/${this.lessons.length}`)),
      h('div', { class: 'train-head-main' },
        h('div', { class: 'train-step' }, t('train.lesson', { n: this.index + 1, total: this.lessons.length })),
        h('div', { class: 'train-title' }, t(l.title)),
        h('div', { class: 'train-goal' }, t(l.goalText)),
        pips,
      ),
      // telefono: niente tasti R e G, ci sono questi pulsanti
      h('div', { class: 'train-actions' },
        iconBtn('info', 'train.more', () => this.toggleExpanded(), 'info'),
        iconBtn('restart', 'train.restart', () => this.startLesson(this.index)),
        iconBtn('skip', 'train.skip', () => this.next()),
      ),
    );
    // dettagli: sul PC sempre aperti, sul telefono si aprono toccando la barra
    const body = h('div', { class: 'train-body' },
      chip,
      ...extra,
      h('div', { class: 'train-tip' }, t(l.tip)),
      h('div', { class: `train-help ${this.helpShown ? 'show' : ''}` }, iconEl('bulb', '', 'train-help-icon'), h('span', {}, t(l.help))),
    );
    this.card.append(head, body);
    this.card.classList.toggle('expanded', this.expanded);
  }

  private toggleExpanded(): void {
    this.expanded = !this.expanded;
    this.card.classList.toggle('expanded', this.expanded);
  }

  /** Tasto numerico dell'incantesimo nella barra (posizione tra quelli disponibili). */
  private keyOf(spellId: string): number {
    return this.game.services.get(S.spells).available().findIndex((x) => x.id === spellId) + 1;
  }

  private showHelp(): void {
    if (this.helpShown) return;
    this.helpShown = true;
    this.card.querySelector('.train-help')?.classList.add('show');
  }

  private showBanner(title: string, sub: string, seconds: number): void {
    clear(this.banner);
    this.banner.className = 'train-banner';
    this.banner.append(h('div', { class: 'train-banner-title' }, title), h('div', { class: 'train-banner-sub' }, sub));
    // forza il riavvio dell'animazione
    void this.banner.offsetWidth;
    this.banner.classList.add('show');
    this.banner.style.setProperty('--dur', `${seconds}s`);
  }

  private floatText(text: string, at: THREE.Vector3, tone: 'good' | 'ok' | 'bad'): void {
    const el = h('div', { class: `train-float ${tone}` }, text);
    const p = this.project(at);
    if (!p) return;
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    this.floats.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }

  private project(at: THREE.Vector3): { x: number; y: number } | null {
    const cam = this.game.services.get(S.render).camera;
    tmpV.copy(at).project(cam);
    if (tmpV.z > 1) return null;
    const w = this.game.uiRoot.clientWidth || window.innerWidth;
    const hgt = this.game.uiRoot.clientHeight || window.innerHeight;
    return { x: (tmpV.x * 0.5 + 0.5) * w, y: (-tmpV.y * 0.5 + 0.5) * hgt };
  }

  /** Barre dei bersagli proiettate sopra le loro teste. */
  private layoutOverlay(): void {
    for (const d of this.dummies) {
      const show = d.alive && !d.done;
      d.bar.classList.toggle('hidden', !show || d.kind.id === 'turret');
      if (!show) continue;
      const top = tmpP.copy(d.obj.position).setY(d.obj.position.y + (d.kind.floats ? 0.7 : d.kind.halfHeight * 2 + 0.35));
      const p = this.project(top);
      if (!p) {
        d.bar.classList.add('hidden');
        continue;
      }
      d.bar.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
      d.fill.style.width = `${(d.kind.positional ? 1 : d.hp / d.kind.hp) * 100}%`;
    }
  }
}
