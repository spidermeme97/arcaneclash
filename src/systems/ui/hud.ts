// HUD: barra incantesimi, mirino o cursore della mano, anteprima webcam con scheletro, suggerimenti,
// notifiche, statistiche e pannello del duello. Solo DOM: leggero e accessibile.
import type { SpellDefinition } from '../../sdk';
import { h, clear } from './dom';
import { iconEl, iconSvg } from './icons';
import { loc, t, type I18nKey } from './i18n';
import { RadialWheel } from './radial';
import { HudMeters } from './meters';
import { ToastQueue, planToast } from './toastPlan';
import type { MarkerPlace } from './offscreen';

interface ToastItem { el: HTMLDivElement; textEl: HTMLDivElement; count: HTMLSpanElement; timer: number; full: string | null; open: boolean }
import { HAND_BONES } from '../gestures/landmarks';
import type { HandInput } from '../gestures/handInput';
import type { HandObservation } from '../../adapters/handtracking/source';
import type { BodyInput } from '../body/bodyInput';
import { ARM } from '../../adapters/bodytracking/source';
import type { DeniedReason } from '../../combat/types';
import { AURA_ICON, auraTone, isLowMana, lowHealthVignette } from './vitals';

export interface HudState {
  spells: SpellDefinition[];
  /** grimorio: quanti incantesimi vanno nell'anello interno della ruota touch (0 = automatico) */
  mainCount?: number;
  selected: string | null;
  /** incantesimo della mano libera (null se la mano libera tiene lo scudo o si gioca col mouse) */
  selectedOff: string | null;
  cooldown: (id: string) => number;
  charge: number;
  offCharge: number;
  aim: { x: number; y: number };
  /** cursore della mano libera (mira o scudo), null se non visibile */
  offAim: { x: number; y: number } | null;
  /** la mano libera sta tenendo lo scudo (il suo cursore diventa uno scudo) */
  offShield?: boolean;
  inputMode: 'kbm' | 'hands';
  pointerLocked: boolean;
  shield: { raised: boolean; stamina: number; broken: boolean; available: boolean };
  /** il mana conta in questa modalità (duello) */
  manaOn?: boolean;
  /** c'è mana a sufficienza per l'incantesimo */
  affordable?: (id: string) => boolean;
  /** cariche pronte (mostrate solo per gli incantesimi con più cariche) */
  charges?: (id: string) => number;
  /** secondo colpo di una combo appena aperta: il tasto si illumina */
  primed?: (id: string) => boolean;
}

/** Aura come la mostra il HUD (compatibile con le aure del nucleo, senza copiarle). */
export interface AuraView {
  readonly id: string;
  readonly kind: string;
  readonly stacks: number;
  readonly remaining: number;
  readonly duration: number;
}

export interface DuelHud {
  myName: string;
  oppName: string;
  myHp: number;
  oppHp: number;
  score: [number, number];
  myIndex: number;
  round: number;
  /** mana 0..1 */
  myMana: number;
  /** null se non lo conosciamo (client vecchio) */
  oppMana: number | null;
  myAuras: readonly AuraView[];
  oppAuras: readonly AuraView[];
  /** carica visibile dell'avversario 0..1 (barra sotto la sua vita) */
  oppCharge: number;
}

/** Fila di icone delle aure: elementi riusati, scritture DOM solo quando qualcosa cambia. */
class AuraStrip {
  readonly el = h('div', { class: 'auras' });
  private chips: Array<{ el: HTMLDivElement; glyph: HTMLSpanElement; stacks: HTMLSpanElement; key: string; stackN: number; t: string }> = [];

  update(list: readonly AuraView[]): void {
    for (let i = 0; i < list.length && i < 8; i++) {
      const a = list[i]!;
      let c = this.chips[i];
      if (!c) {
        const glyph = h('span', { class: 'aura-glyph' });
        const stacks = h('span', { class: 'aura-stacks' });
        c = { el: h('div', { class: 'aura' }, glyph, stacks), glyph, stacks, key: '', stackN: -1, t: '' };
        this.chips.push(c);
        this.el.appendChild(c.el);
      }
      const key = `${a.kind}`;
      if (c.key !== key) {
        c.key = key;
        c.el.className = `aura ${auraTone(a.kind)} k-${a.kind}`;
        // svg fisso del nostro codice (gameIcons.ts), mai testo esterno
        c.glyph.innerHTML = iconSvg(AURA_ICON[a.kind] ?? '') ?? iconSvg('info')!;
        c.el.title = a.id;
      }
      if (c.stackN !== a.stacks) {
        c.stackN = a.stacks;
        c.stacks.textContent = a.stacks > 1 ? String(a.stacks) : '';
      }
      // timer circolare: frazione di durata rimasta, a passi del 2% (meno scritture)
      const t = (a.duration > 0 ? Math.round((a.remaining / a.duration) * 50) / 50 : 1).toFixed(2);
      if (c.t !== t) {
        c.t = t;
        c.el.style.setProperty('--t', t);
      }
      c.el.hidden = false;
    }
    for (let i = Math.min(list.length, 8); i < this.chips.length; i++) {
      const c = this.chips[i]!;
      if (!c.el.hidden) c.el.hidden = true;
    }
  }
}

/** Numeri volanti: un pool di elementi riusati (al massimo FCT_POOL a schermo). */
const FCT_POOL = 24;

/** Touch: incantesimi per anello del ventaglio attorno a Lancia (oltre si apre un secondo anello). */
export const FAN_RING = 6;

/** Posto di uno slot nel ventaglio touch: anello (0 interno, 1 esterno), indice nell'anello e quanti ce ne sono. */
export function fanSlot(i: number, n: number, mainCount = 0): { ring: number; j: number; m: number } {
  // grimorio: le principali nell'anello interno, le secondarie in quello esterno
  if (mainCount > 0 && n > mainCount) return i < mainCount ? { ring: 0, j: i, m: mainCount } : { ring: 1, j: i - mainCount, m: n - mainCount };
  if (n <= FAN_RING) return { ring: 0, j: i, m: n };
  const inner = Math.ceil(n / 2);
  return i < inner ? { ring: 0, j: i, m: inner } : { ring: 1, j: i - inner, m: n - inner };
}

export class Hud {
  readonly root: HTMLDivElement;
  /** barre dei moduli (vita del giocatore, Vigore, Risonanza...): hud.meters.get(id, opzioni) */
  readonly meters = new HudMeters();
  readonly wheel = new RadialWheel();
  private bar = h('div', { class: 'spellbar' });
  private spellName = h('div', { class: 'spell-name' });
  /** touch: icona dell'incantesimo scelto sopra il pulsante Lancia (con anello di carica e ricarica) */
  private castSpell = h('div', { class: 'cast-spell' });
  private castSpellId = '';
  private crosshair = h('div', { class: 'crosshair' });
  private handCursor = h('div', { class: 'hand-cursor hidden' });
  private offCursor = h('div', { class: 'hand-cursor off hidden' });
  private shieldMeter = h('div', { class: 'shield-meter hidden' }, iconEl('ward', '', 'shield-icon'), h('div', { class: 'shield-track' }, h('div', { class: 'shield-fill' })));
  private shieldFill: HTMLDivElement;
  private hint = h('div', { class: 'hint' });
  private toasts = h('div', { class: 'toasts' });
  private toastQueue = new ToastQueue<ToastItem>();
  private stats = h('pre', { class: 'stats hidden' });
  private center = h('div', { class: 'center-msg' });
  private clickToPlay = h('div', { class: 'click-to-play hidden' }, t('hud.clickToPlay'));
  private recording = h('div', { class: 'recording hidden' }, t('hud.recording'));
  private duel = h('div', { class: 'duel-hud hidden' });
  private cam = h('div', { class: 'webcam hidden' });
  private camCanvas = h('canvas', { width: 320, height: 240 });
  private camVideo: HTMLVideoElement | null = null;
  private camStatus = h('div', { class: 'webcam-status' });
  private slots = new Map<string, HTMLDivElement>();
  private barKey = '';
  private centerTimer = 0;
  private hintKey: I18nKey | null = null;
  private vignette = h('div', { class: 'low-hp' });
  private vignetteKey = '';
  private fctLayer = h('div', { class: 'fct-layer' });
  private fctPool: HTMLDivElement[] = [];
  private fctNext = 0;
  /** stato dei tasti per non riscrivere il DOM a ogni frame */
  private slotState = new Map<string, { nomana: boolean; primed: boolean; charges: string }>();
  visible = false;
  /** pulsante del menu in alto a sinistra (pausa: impostazioni, esci): lo collega l'App */
  onMenu: (() => void) | null = null;
  private menuBtn = h('button', { class: 'menu-btn', type: 'button', onclick: () => this.onMenu?.() });
  /** «Torna al menu» del pannello di fine partita: lo collega l'App */
  onQuit: (() => void) | null = null;
  private endTitle = h('div', { class: 'match-end-title' });
  private endRematch = h('button', { class: 'btn accent', type: 'button' });
  private endKey = h('div', { class: 'match-end-key' });
  private endQuit = h('button', { class: 'btn ghost', type: 'button', onclick: () => this.onQuit?.() });
  private endPanel = h(
    'div',
    { class: 'match-end hidden', role: 'dialog' },
    this.endTitle,
    h('div', { class: 'match-end-actions' }, this.endRematch, this.endQuit),
    this.endKey,
  );
  private endOnRematch: (() => void) | null = null;
  /** codice della stanza: resta in vista per tutta la partita, un tocco copia il link */
  private roomChip = h('button', { class: 'room-chip hidden', type: 'button' });
  private roomLink = '';
  /** segno sopra il nemico / freccia sul bordo quando è fuori schermo */
  private enemyMark = h('div', { class: 'enemy-mark hidden' }, h('div', { class: 'enemy-arrow' }));
  private enemyKey = '';

  constructor(parent: HTMLElement) {
    this.menuBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
    this.menuBtn.setAttribute('aria-label', t('pause.title'));
    this.menuBtn.title = `${t('pause.title')} (Esc)`;
    this.shieldFill = this.shieldMeter.querySelector('.shield-fill') as HTMLDivElement;
    this.cam.append(this.camCanvas, this.camStatus);
    this.root = h(
      'div',
      { class: 'hud hidden' },
      h('div', { class: 'top' }, this.bar, this.spellName),
      this.crosshair,
      this.handCursor,
      this.offCursor,
      this.shieldMeter,
      this.vignette,
      this.fctLayer,
      this.hitMark,
      this.castSpell,
      this.hint,
      this.toasts,
      this.stats,
      this.center,
      this.clickToPlay,
      this.recording,
      this.duel,
      this.cam,
      this.wheel.el,
      this.menuBtn,
      this.meters.el,
      this.endPanel,
      this.enemyMark,
    );
    this.roomChip.addEventListener('click', () => {
      if (!this.roomLink) return;
      void navigator.clipboard?.writeText(this.roomLink).then(() => this.toast(t('toast.copied'))).catch(() => {});
    });
    this.endRematch.addEventListener('click', () => {
      if (!this.endOnRematch || this.endRematch.disabled) return;
      this.endOnRematch();
    });
    parent.appendChild(this.root);
  }

  show(v: boolean): void {
    this.visible = v;
    this.root.classList.toggle('hidden', !v);
  }

  /**
   * Avviso breve in alto: una riga (i testi lunghi si aprono al tocco), al massimo due insieme,
   * niente doppioni (uno uguale riparte e mostra ×N), un tocco lo chiude.
   */
  toast(text: string, kind: 'info' | 'warn' | 'error' = 'info', ms = 2500, short?: string): void {
    const plan = planToast(text, { short, ms });
    const r = this.toastQueue.push(`${kind}|${plan.line}`, () => {
      const textEl = h('div', { class: 'toast-text' }, plan.line);
      const count = h('span', { class: 'toast-count' });
      const el = h('div', { class: `toast ${kind}${plan.full ? ' more' : ''}`, role: 'status' }, iconEl(kind === 'info' ? 'bulb' : 'info', '', 'toast-icon'), textEl, count);
      const item: ToastItem = { el, textEl, count, timer: 0, full: plan.full, open: false };
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (item.full && !item.open) {
          // primo tocco: mostra tutto il testo e resta finché non lo richiudi
          item.open = true;
          el.classList.add('open');
          textEl.textContent = item.full;
          clearTimeout(item.timer);
        } else this.dropToast(item);
      });
      this.toasts.appendChild(el);
      return item;
    });
    for (const old of r.evicted) this.dropToast(old, true);
    const item = r.item;
    if (!r.isNew) {
      item.count.textContent = `×${r.count}`;
      item.el.classList.remove('bump');
      void item.el.offsetWidth;
      item.el.classList.add('bump');
    }
    if (!item.open) {
      clearTimeout(item.timer);
      item.timer = window.setTimeout(() => this.dropToast(item), plan.ms);
    }
  }

  private dropToast(item: ToastItem, now = false): void {
    clearTimeout(item.timer);
    this.toastQueue.remove(item);
    if (now) return void item.el.remove();
    item.el.classList.add('out');
    setTimeout(() => item.el.remove(), 350);
  }

  /**
   * Pannello di fine partita, toccabile (telefono) e cliccabile: Rivincita e Torna al menu.
   * null lo chiude. waiting = la rivincita è chiesta e aspetta l'avversario.
   */
  matchEnd(end: { title: string; onRematch: () => void; waiting?: boolean } | null): void {
    this.endPanel.classList.toggle('hidden', !end);
    this.endOnRematch = end ? end.onRematch : null;
    if (!end) return;
    this.endTitle.textContent = end.title;
    this.endRematch.textContent = end.waiting ? t('duel.rematchSent') : t('duel.rematch');
    this.endRematch.disabled = !!end.waiting;
    this.endQuit.textContent = t('pause.menu');
    this.endKey.textContent = t('duel.rematchKey');
  }

  /** codice della stanza in vista (null = nessuna stanza); waiting = in attesa: più grande */
  setRoom(code: string | null, link = '', waiting = false): void {
    this.roomLink = link;
    this.roomChip.classList.toggle('hidden', !code);
    this.roomChip.classList.toggle('waiting', waiting);
    if (!code) return;
    this.roomChip.textContent = t('duel.roomCode', { code });
    this.roomChip.title = link ? t('duel.roomCopy') : '';
  }

  /** indicatore del nemico (null = nascosto). Scrive nel DOM solo se cambia. */
  setEnemyMarker(m: MarkerPlace | null): void {
    if (!m) {
      if (this.enemyKey !== '') {
        this.enemyKey = '';
        this.enemyMark.classList.add('hidden');
      }
      return;
    }
    const x = Math.round(m.x);
    const y = Math.round(m.y);
    const a = m.onScreen ? 90 : Math.round((m.angle * 180) / Math.PI);
    const key = `${x}|${y}|${a}|${m.onScreen ? 1 : 0}`;
    if (key === this.enemyKey) return;
    this.enemyKey = key;
    this.enemyMark.classList.remove('hidden');
    this.enemyMark.classList.toggle('off', !m.onScreen);
    this.enemyMark.style.transform = `translate(${x}px, ${y}px) rotate(${a}deg)`;
  }

  message(text: string, ms = 1500): void {
    this.center.textContent = text;
    this.center.classList.add('show');
    this.centerTimer = ms / 1000;
  }

  setHint(key: I18nKey | null): void {
    if (this.hintKey === key) return;
    this.hintKey = key;
    this.hint.textContent = key ? t(key) : '';
  }

  setRecording(on: boolean): void {
    this.recording.classList.toggle('hidden', !on);
  }

  setStats(text: string | null): void {
    this.stats.classList.toggle('hidden', text === null);
    if (text !== null) this.stats.textContent = text;
  }

  setWebcam(video: HTMLVideoElement | null, visible: boolean): void {
    this.cam.classList.toggle('hidden', !video || !visible);
    if (video && video !== this.camVideo) {
      this.camVideo?.remove();
      video.className = 'webcam-video';
      this.cam.prepend(video);
      this.camVideo = video;
    }
    if (!video) {
      this.camVideo?.remove();
      this.camVideo = null;
    }
  }

  /** Lancio negato: lo slot lampeggia (blu se manca il mana, e trema la barra del mana). */
  denied(spellId: string, reason: DeniedReason = 'cooldown'): void {
    const el = this.slots.get(spellId);
    if (el) {
      el.classList.remove('denied', 'denied-mana');
      void el.offsetWidth; // riavvia l'animazione
      el.classList.add('denied');
      if (reason === 'mana') el.classList.add('denied-mana');
    }
    if (reason === 'mana') this.message(t('combat.noMana'), 500);
    if (reason === 'mana' && this.duelEls) {
      const mp = this.duelEls.mana[0].parentElement!;
      mp.classList.remove('shake');
      void mp.offsetWidth;
      mp.classList.add('shake');
    }
    if (reason === 'stunned' || reason === 'silenced') this.message(t(reason === 'stunned' ? 'combat.stunned' : 'combat.silenced'), 600);
  }

  /**
   * Numero volante in coordinate dello schermo (0..1). `tone`: out = colpo inflitto, in = colpo subito,
   * heal = cura, info = testo (immune, congelato…). `big` = colpo grosso rispetto alla tua media.
   */
  floatNumber(text: string, x: number, y: number, tone: 'out' | 'in' | 'heal' | 'info', big = false): void {
    let el = this.fctPool[this.fctNext];
    if (!el) {
      el = h('div', { class: 'fct' });
      el.addEventListener('animationend', () => (el!.hidden = true));
      this.fctPool[this.fctNext] = el;
      this.fctLayer.appendChild(el);
    }
    this.fctNext = (this.fctNext + 1) % FCT_POOL;
    el.hidden = false;
    el.textContent = text;
    el.className = `fct ${tone}${big ? ' big' : ''}`;
    // piccola dispersione orizzontale così i numeri vicini non si sovrappongono
    const jitter = ((this.fctNext * 37) % 9) - 4;
    el.style.left = `calc(${(x * 100).toFixed(2)}% + ${jitter * 6}px)`;
    el.style.top = `${(y * 100).toFixed(2)}%`;
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
  }

  /** Scheletri delle mani sopra l'anteprima (specchiati come la webcam), con ruolo di ciascuna. */
  drawHand(hands: HandInput): void {
    if (this.cam.classList.contains('hidden')) return;
    const ctx = this.camCanvas.getContext('2d');
    if (!ctx) return;
    const { width: w, height: hgt } = this.camCanvas;
    ctx.clearRect(0, 0, w, hgt);
    const st = hands.status;
    this.cam.classList.toggle('engaged', st.engaged);
    this.cam.classList.toggle('lost', !st.present);
    const label = (c: typeof st.main, role: string) =>
      c.present ? `${role}: ${c.engaged ? c.poses.join(' · ') || '…' : t('hand.notEngaged')}` : null;
    const parts = [label(st.main, t('hand.role.main')), label(st.off, st.offMode === 'shield' ? t('hand.role.shield') : t('hand.role.off'))].filter(Boolean);
    this.camStatus.textContent = parts.length ? parts.join('  |  ') : t('hand.lost');
    this.drawSkeleton(ctx, hands.view('main').obs, st.main.engaged, '#ffd36b', st.main.side === 'Right' ? 'D' : 'S', w, hgt);
    this.drawSkeleton(ctx, hands.view('off').obs, st.off.engaged, st.offMode === 'shield' ? '#8fd3ff' : '#c9a8ff', st.off.side === 'Right' ? 'D' : 'S', w, hgt);
  }

  /**
   * Debug di testa e braccia sopra l'anteprima (specchiato come la webcam): punti del viso e iridi,
   * freccia della direzione con il cerchio della zona ferma, braccia, e righe di stato. Va chiamato dopo drawHand.
   */
  /** anteprima grande per il debug di testa e braccia */
  camDebug(on: boolean): void {
    if (this.cam.classList.contains('debug') !== on) this.cam.classList.toggle('debug', on);
  }

  drawBody(body: BodyInput, headOn: boolean, armsOn: boolean): void {
    this.camDebug(true);
    if (this.cam.classList.contains('hidden')) return;
    const ctx = this.camCanvas.getContext('2d');
    if (!ctx) return;
    const { width: w, height: hgt } = this.camCanvas;
    const dbg = body.source?.debug;
    const X = (x: number) => (1 - x) * w;
    const Y = (y: number) => y * hgt;
    const look = body.head;
    const deg = 180 / Math.PI;
    if (dbg?.faceOk && headOn) {
      const f = dbg.face;
      ctx.fillStyle = 'rgba(120, 230, 255, 0.55)';
      for (let i = 0; i < 468; i += 2) ctx.fillRect(X(f[i * 3]!) - 0.75, Y(f[i * 3 + 1]!) - 0.75, 1.5, 1.5);
      ctx.fillStyle = '#ff5ad1';
      for (const i of [468, 473]) {
        ctx.beginPath();
        ctx.arc(X(f[i * 3]!), Y(f[i * 3 + 1]!), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // freccia: dove punta (testa + occhi) rispetto al dritto; cerchio = zona ferma
      const nx = X(f[3]!);
      const ny = Y(f[4]!);
      const k = 2.2; // pixel per grado
      const dz = look.params.deadZoneDeg * k;
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(nx, ny, dz, dz * look.params.pitchDeadScale, 0, 0, Math.PI * 2);
      ctx.stroke();
      const dyaw = (look.head.yaw - look.neutral.yaw) * deg;
      const dpitch = (look.head.pitch - look.neutral.pitch) * deg;
      const moving = look.rate.yaw !== 0 || look.rate.pitch !== 0;
      ctx.strokeStyle = moving ? '#7dff8a' : '#ffd36b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      // yaw positivo = sinistra del giocatore = sinistra nello specchio
      ctx.moveTo(nx, ny);
      ctx.lineTo(nx - dyaw * k, ny - dpitch * k);
      ctx.stroke();
    }
    if (dbg?.armsOk && armsOn) {
      const a = dbg.arms;
      const P = (i: number) => [X(a[i * 3]!), Y(a[i * 3 + 1]!), a[i * 3 + 2]!] as const;
      ctx.lineWidth = 3;
      for (const [p, q] of [[ARM.lShoulder, ARM.rShoulder], [ARM.lShoulder, ARM.lElbow], [ARM.lElbow, ARM.lWrist], [ARM.rShoulder, ARM.rElbow], [ARM.rElbow, ARM.rWrist]] as const) {
        const A = P(p);
        const B = P(q);
        ctx.strokeStyle = Math.min(A[2], B[2]) >= body.arms.params.minVisibility ? (body.running ? '#7dff8a' : '#9be7ff') : 'rgba(255,255,255,0.25)';
        ctx.beginPath();
        ctx.moveTo(A[0], A[1]);
        ctx.lineTo(B[0], B[1]);
        ctx.stroke();
      }
    }
    // righe di stato in alto
    const lines: string[] = [];
    const sign = (v: number) => (v >= 0 ? '+' : '') + v.toFixed(0);
    if (body.status !== 'ready') lines.push(`modelli: ${body.status === 'loading' ? 'caricamento…' : body.status}`);
    if (headOn && body.status === 'ready') {
      if (!dbg?.faceOk) lines.push('TESTA: viso non visto');
      else if (!look.ready) lines.push('TESTA: guarda dritto… (centro)');
      else {
        const r = look.rate;
        const dir = `${r.yaw > 0 ? '◀' : r.yaw < 0 ? '▶' : ''}${r.pitch > 0 ? '▲' : r.pitch < 0 ? '▼' : ''}` || 'fermo';
        lines.push(`TESTA ${sign((look.head.yaw - look.neutral.yaw) * deg)}° ${sign((look.head.pitch - look.neutral.pitch) * deg)}° incl ${sign(look.head.roll * deg)}°  occhi ${sign(look.gaze.yaw * deg)}°/${sign(look.gaze.pitch * deg)}°  ${dir}`);
      }
    }
    if (armsOn && body.status === 'ready') {
      const b = body.arms;
      const hnd = body.handArms;
      lines.push(`CORSA ${body.running ? 'SÌ' : 'no'}  corpo ${dbg?.armsOk ? `${b.cadence.toFixed(1)}/s c${b.correlation.toFixed(1)}` : 'non visto'}  mani ${hnd.cadence.toFixed(1)}/s c${hnd.correlation.toFixed(1)}`);
    }
    ctx.font = '11px system-ui, sans-serif';
    for (let i = 0; i < lines.length; i++) {
      const y = 4 + i * 15;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(0, y, w, 14);
      ctx.fillStyle = '#fff';
      ctx.fillText(lines[i]!, 4, y + 11);
    }
  }

  private drawSkeleton(ctx: CanvasRenderingContext2D, obs: HandObservation | null, engaged: boolean, color: string, tag: string, w: number, hgt: number): void {
    if (!obs) return;
    const img = obs.image;
    const X = (i: number) => (1 - img[i * 3]!) * w;
    const Y = (i: number) => img[i * 3 + 1]! * hgt;
    ctx.lineWidth = 3;
    ctx.strokeStyle = engaged ? color : 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    for (const [a, b] of HAND_BONES) {
      ctx.moveTo(X(a), Y(a));
      ctx.lineTo(X(b), Y(b));
    }
    ctx.stroke();
    ctx.fillStyle = engaged ? '#fffbe8' : '#ffffff';
    for (let i = 0; i < 21; i++) {
      ctx.beginPath();
      ctx.arc(X(i), Y(i), i % 4 === 0 ? 4 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
    // etichetta della mano (D = destra, S = sinistra) vicino al polso
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = engaged ? color : '#ffffff';
    ctx.fillText(tag, X(0) - 5, Math.min(hgt - 18, Y(0) + 20));
  }

  // barre della vita persistenti: animate (con scia del danno) invece di essere ricreate
  private duelEls: {
    names: [HTMLSpanElement, HTMLSpanElement];
    pips: [HTMLSpanElement, HTMLSpanElement];
    fills: [HTMLDivElement, HTMLDivElement];
    trails: [HTMLDivElement, HTMLDivElement];
    mana: [HTMLDivElement, HTMLDivElement];
    auras: [AuraStrip, AuraStrip];
    cast: HTMLDivElement;
    castFill: HTMLDivElement;
    round: HTMLSpanElement;
  } | null = null;
  /** ultimo valore scritto per ogni campo del pannello (niente scritture DOM se non cambia) */
  private duelLast = new Map<string, string>();

  private write(key: string, value: string, apply: () => void): void {
    if (this.duelLast.get(key) === value) return;
    this.duelLast.set(key, value);
    apply();
  }
  private hitMark = h('div', { class: 'hit-marker' });

  setDuel(d: DuelHud | null): void {
    this.write('visible', d ? '1' : '0', () => this.duel.classList.toggle('hidden', !d));
    if (!d) {
      this.write('vig', '0', () => (this.vignette.style.opacity = '0'));
      return;
    }
    if (!this.duelEls) {
      clear(this.duel);
      const make = (side: 'left' | 'right') => {
        const name = h('span', { class: 'hp-label' });
        const pips = h('span', { class: 'hp-pips' }, h('i', {}), h('i', {}));
        const head = h('div', { class: 'hp-name' }, name, pips);
        const trail = h('div', { class: 'hp-trail' });
        const fill = h('div', { class: 'hp-fill' });
        const mana = h('div', { class: 'mp-fill' });
        const auras = new AuraStrip();
        const block = h('div', { class: `hp ${side}` }, head, h('div', { class: 'hp-track' }, trail, fill), h('div', { class: 'mp-track' }, mana), auras.el);
        this.duel.appendChild(block);
        return { name, pips, trail, fill, mana, auras, block };
      };
      const l = make('left');
      const round = h('span', { class: 'round-text' });
      // il codice della stanza sta sotto il numero del round, sempre visibile
      this.duel.appendChild(h('div', { class: 'round' }, round, this.roomChip));
      const r = make('right');
      // barra di carica dell'avversario: vedi quando sta per lanciare (e puoi alzare lo scudo)
      const castFill = h('div', { class: 'cast-fill' });
      const cast = h('div', { class: 'cast-bar' }, castFill);
      r.block.appendChild(cast);
      this.duelEls = {
        names: [l.name, r.name],
        pips: [l.pips, r.pips],
        fills: [l.fill, r.fill],
        trails: [l.trail, r.trail],
        mana: [l.mana, r.mana],
        auras: [l.auras, r.auras],
        cast,
        castFill,
        round,
      };
      this.duelLast.clear();
    }
    const e = this.duelEls;
    // round vinti: pallini disegnati in CSS (pieni = vinti)
    const pips = (el: HTMLSpanElement, n: number) => {
      for (let k = 0; k < el.children.length; k++) el.children[k]!.classList.toggle('on', k < n);
    };
    const myWins = d.score[d.myIndex] ?? 0;
    const oppWins = d.score[1 - d.myIndex] ?? 0;
    this.write('n0', `${d.myName}|${myWins}`, () => {
      e.names[0].textContent = d.myName;
      pips(e.pips[0], myWins);
    });
    this.write('n1', `${d.oppName}|${oppWins}`, () => {
      e.names[1].textContent = d.oppName;
      pips(e.pips[1], oppWins);
    });
    this.write('round', String(d.round), () => (e.round.textContent = t('duel.round', { n: d.round })));
    const hp: [number, number] = [d.myHp, d.oppHp];
    const mp: [number | null, number | null] = [d.myMana, d.oppMana];
    for (let i = 0; i < 2; i++) {
      const w = `${Math.max(0, Math.round(hp[i]! * 10) / 10)}%`;
      this.write(`hp${i}`, w, () => {
        e.fills[i]!.style.width = w;
        e.trails[i]!.style.width = w; // la scia ha una transizione più lenta e ritardata (CSS)
      });
      const m = mp[i] ?? null;
      const mw = m === null ? 'none' : `${(Math.round(m * 200) / 2).toFixed(1)}%`;
      this.write(`mp${i}`, mw, () => {
        const track = e.mana[i]!.parentElement!;
        track.hidden = m === null;
        if (m !== null) e.mana[i]!.style.width = mw;
        track.classList.toggle('low', m !== null && isLowMana(m));
      });
    }
    e.auras[0].update(d.myAuras);
    e.auras[1].update(d.oppAuras);
    const ch = d.oppCharge > 0.02 ? (Math.round(d.oppCharge * 50) / 50).toFixed(2) : '0';
    this.write('cast', ch, () => {
      e.cast.classList.toggle('on', ch !== '0');
      e.castFill.style.width = `${Number(ch) * 100}%`;
    });
    // vita bassa: bordo rosso che pulsa sempre più in fretta
    const v = lowHealthVignette(d.myHp / 100);
    const vk = `${v.opacity.toFixed(2)}|${v.hz.toFixed(1)}`;
    this.write('vig', vk, () => {
      this.vignette.style.opacity = v.opacity.toFixed(2);
      this.vignette.style.setProperty('--pulse', `${v.hz > 0 ? (1 / v.hz).toFixed(2) : 0}s`);
    });
  }

  /** Conferma del colpo inflitto sul mirino. */
  hitMarker(strong = false): void {
    const el = this.hitMark;
    el.classList.remove('show', 'strong');
    void el.offsetWidth;
    el.classList.add('show');
    if (strong) el.classList.add('strong');
  }

  update(s: HudState, dt: number): void {
    if (!this.visible) return;
    // barra incantesimi: ricostruita solo se cambia l'elenco
    const key = `${s.mainCount ?? 0}|${s.spells.map((x) => x.id).join(',')}`;
    if (key !== this.barKey) {
      this.barKey = key;
      clear(this.bar);
      this.slots.clear();
      this.slotState.clear();
      const split = !!s.mainCount && s.spells.length > s.mainCount;
      this.bar.classList.toggle('rings-2', split || s.spells.length > FAN_RING);
      s.spells.forEach((sp, i) => {
        const slot = h('div', { class: 'slot', title: loc(sp.name) }, iconEl(sp.id, sp.icon), h('span', { class: 'key' }, String(i + 1)), h('span', { class: 'charges' }));
        slot.style.setProperty('--c', sp.color);
        // posto nel ventaglio touch (lo usa solo il CSS dei comandi touch)
        const f = fanSlot(i, s.spells.length, s.mainCount ?? 0);
        slot.dataset.ring = String(f.ring);
        slot.style.setProperty('--j', String(f.j));
        slot.style.setProperty('--m', String(f.m));
        this.bar.appendChild(slot);
        this.slots.set(sp.id, slot);
      });
    }
    for (const sp of s.spells) {
      const el = this.slots.get(sp.id)!;
      el.classList.toggle('selected', sp.id === s.selected);
      el.classList.toggle('selected-off', sp.id === s.selectedOff && sp.id !== s.selected);
      el.style.setProperty('--cd', String(s.cooldown(sp.id)));
      // stati del tasto: senza mana (spento), combo pronta (bagliore), cariche (numerino)
      let st = this.slotState.get(sp.id);
      if (!st) {
        st = { nomana: false, primed: false, charges: '' };
        this.slotState.set(sp.id, st);
      }
      const nomana = !!s.manaOn && !!s.affordable && !s.affordable(sp.id);
      if (st.nomana !== nomana) el.classList.toggle('nomana', (st.nomana = nomana));
      const primed = !!s.primed?.(sp.id);
      if (st.primed !== primed) el.classList.toggle('primed', (st.primed = primed));
      const charges = sp.charges > 1 && s.charges ? String(s.charges(sp.id)) : '';
      if (st.charges !== charges) {
        st.charges = charges;
        (el.querySelector('.charges') as HTMLSpanElement).textContent = charges;
      }
    }
    const cur = s.spells.find((x) => x.id === s.selected) ?? s.spells[0];
    if (cur && cur.id !== this.castSpellId) {
      this.castSpellId = cur.id;
      this.castSpell.innerHTML = iconSvg(cur.id) ?? iconSvg('info')!;
      this.castSpell.style.setProperty('--c', cur.color);
    }
    if (cur) {
      this.castSpell.style.setProperty('--cd', String(s.cooldown(cur.id)));
      this.castSpell.style.setProperty('--charge', String(s.charge));
    }
    const off = s.selectedOff ? s.spells.find((x) => x.id === s.selectedOff) : null;
    const name = cur ? loc(cur.name) : '';
    const text = off ? `${loc(off.name)}   ·   ${name}` : name;
    if (this.spellName.textContent !== text) this.spellName.textContent = text;

    // mirino / cursori delle mani
    const hands = s.inputMode === 'hands';
    this.crosshair.classList.toggle('hidden', hands);
    this.handCursor.classList.toggle('hidden', !hands);
    const target = hands ? this.handCursor : this.crosshair;
    target.style.setProperty('--charge', String(s.charge));
    if (hands) {
      this.handCursor.style.left = `${((s.aim.x + 1) / 2) * 100}%`;
      this.handCursor.style.top = `${((1 - s.aim.y) / 2) * 100}%`;
      this.hitMark.style.left = this.handCursor.style.left;
      this.hitMark.style.top = this.handCursor.style.top;
    } else {
      this.hitMark.style.left = '50%';
      this.hitMark.style.top = '50%';
    }
    const showOff = hands && !!s.offAim;
    this.offCursor.classList.toggle('hidden', !showOff);
    if (showOff && s.offAim) {
      this.offCursor.classList.toggle('shield', !s.selectedOff || !!s.offShield);
      this.offCursor.style.setProperty('--charge', String(s.offCharge));
      this.offCursor.style.left = `${((s.offAim.x + 1) / 2) * 100}%`;
      this.offCursor.style.top = `${((1 - s.offAim.y) / 2) * 100}%`;
    }
    this.clickToPlay.classList.toggle('hidden', hands || s.pointerLocked);

    // stamina dello scudo: visibile quando serve (alzato, in ricarica o rotto)
    const sh = s.shield;
    this.shieldMeter.classList.toggle('hidden', !sh.available || (!sh.raised && sh.stamina >= 0.999 && !sh.broken));
    this.shieldMeter.classList.toggle('raised', sh.raised);
    this.shieldMeter.classList.toggle('broken', sh.broken);
    this.shieldFill.style.width = `${(sh.stamina * 100).toFixed(1)}%`;

    if (this.centerTimer > 0) {
      this.centerTimer -= dt;
      if (this.centerTimer <= 0) this.center.classList.remove('show');
    }
  }
}
