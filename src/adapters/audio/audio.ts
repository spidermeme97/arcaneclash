// Audio con WebAudio: suoni sintetizzati in codice, più una banca di campioni CC0 (public/sfx, vedi
// samples.ts) che li sostituisce o si sovrappone. Se i file mancano il gioco suona lo stesso (solo sintesi).
// L'AudioContext nasce al primo gesto dell'utente (regola dei browser).
import { loadSamples, pickVariant, SAMPLE_BANK, sampleFiles } from './samples';
export type SoundId =
  | 'whoosh'
  | 'boom'
  | 'boom-small'
  | 'crack'
  | 'freeze'
  | 'wind'
  | 'charge'
  | 'grow'
  | 'rewind'
  | 'debris'
  | 'magic'
  | 'ui-tick'
  | 'ui-confirm'
  | 'engage'
  | 'hurt'
  | 'ward'
  | 'vortex'
  // ── upgrade: suoni delle meccaniche (Santuario, corpo a corpo, Intonazione, parata riflessa) ──
  | 'domain-open'
  | 'domain-clash'
  | 'domain-break'
  | 'spark'
  | 'punch-light'
  | 'punch-heavy'
  | 'chant-step'
  | 'reflect'
  | 'dash'
  | 'land'
  | 'heal';

export interface PlayOptions {
  position?: { x: number; y: number; z: number };
  volume?: number;
  pitch?: number;
}

export interface LoopHandle {
  setIntensity(v: number): void;
  stop(): void;
}

const MAX_VOICES = 28;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private voices = 0;
  private lastPlayed = new Map<SoundId, number>();
  private volume = 0.8;
  private muted = false;
  /** campioni decodificati per nome di file (vuota finché non arrivano o se mancano) */
  private buffers = new Map<string, AudioBuffer>();

  /** Da chiamare in un gestore di click/tasto. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return; // niente audio: il gioco funziona lo stesso
    }
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    this.master = this.ctx.createGain();
    this.master.connect(comp).connect(this.ctx.destination);
    this.applyVolume();
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const base = (import.meta.env?.BASE_URL as string | undefined) ?? '/';
    void loadSamples(this.ctx, base, sampleFiles()).then((m) => {
      this.buffers = m;
    });
  }

  /** Suona il campione del suono, se c'è. Ritorna se il sintetizzatore va comunque suonato. */
  private sample(id: SoundId, out: AudioNode, pitch: number): boolean {
    const spec = SAMPLE_BANK[id];
    if (!spec) return true;
    const v = pickVariant(spec, Math.random(), Math.random());
    const buf = this.buffers.get(v.file);
    if (!buf) return true;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = v.rate * pitch;
    const g = ctx.createGain();
    g.gain.value = spec.gain;
    src.connect(g).connect(out);
    src.start();
    this.track(src);
    return spec.mix === 'layer';
  }

  setVolume(v: number, muted: boolean): void {
    this.volume = v;
    this.muted = muted;
    this.applyVolume();
  }

  private applyVolume(): void {
    if (this.ctx) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  setListener(pos: { x: number; y: number; z: number }, forward: { x: number; y: number; z: number }): void {
    const l = this.ctx?.listener;
    if (!l || !l.positionX) return;
    if (![pos.x, pos.y, pos.z, forward.x, forward.y, forward.z].every(Number.isFinite)) return;
    const t = this.ctx!.currentTime;
    l.positionX.setTargetAtTime(pos.x, t, 0.02);
    l.positionY.setTargetAtTime(pos.y, t, 0.02);
    l.positionZ.setTargetAtTime(pos.z, t, 0.02);
    l.forwardX.setTargetAtTime(forward.x, t, 0.02);
    l.forwardY.setTargetAtTime(forward.y, t, 0.02);
    l.forwardZ.setTargetAtTime(forward.z, t, 0.02);
  }

  private out(opts: PlayOptions): AudioNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = opts.volume ?? 1;
    if (opts.position) {
      const p = ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 4;
      p.maxDistance = 200;
      p.rolloffFactor = 1;
      p.positionX.value = opts.position.x;
      p.positionY.value = opts.position.y;
      p.positionZ.value = opts.position.z;
      g.connect(p).connect(this.master);
    } else {
      g.connect(this.master);
    }
    return g;
  }

  private noise(dest: AudioNode, dur: number, filter: BiquadFilterType, f0: number, f1: number, q = 1, gain = 1, attack = 0.005): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const bq = ctx.createBiquadFilter();
    bq.type = filter;
    bq.Q.value = q;
    bq.frequency.setValueAtTime(f0, t);
    bq.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bq).connect(g).connect(dest);
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
    this.track(src);
  }

  private tone(dest: AudioNode, type: OscillatorType, f0: number, f1: number, dur: number, gain = 0.5, delay = 0): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    this.track(o);
  }

  private track(node: AudioScheduledSourceNode): void {
    this.voices++;
    node.onended = () => this.voices--;
  }

  play(id: SoundId, opts: PlayOptions = {}): void {
    if (!this.ctx || this.muted || this.voices > MAX_VOICES) return;
    // anti-raffica: lo stesso suono non più di una volta ogni 40 ms
    const now = this.ctx.currentTime;
    if (now - (this.lastPlayed.get(id) ?? -1) < 0.04) return;
    this.lastPlayed.set(id, now);
    const out = this.out(opts);
    const p = opts.pitch ?? 1;
    if (!this.sample(id, out, p)) return;
    switch (id) {
      case 'whoosh':
        this.noise(out, 0.45, 'bandpass', 400 * p, 2200 * p, 1.2, 0.6, 0.05);
        break;
      case 'boom':
        this.tone(out, 'sine', 140 * p, 32, 0.9, 0.9);
        this.noise(out, 1.1, 'lowpass', 2400 * p, 120, 0.7, 0.9);
        this.noise(out, 0.25, 'highpass', 3000, 900, 0.7, 0.3);
        break;
      case 'boom-small':
        this.tone(out, 'sine', 180 * p, 50, 0.4, 0.6);
        this.noise(out, 0.45, 'lowpass', 3000 * p, 200, 0.7, 0.5);
        break;
      case 'crack':
        this.noise(out, 0.35, 'highpass', 6000, 1500, 0.8, 0.9, 0.001);
        this.tone(out, 'square', 90 * p, 40, 0.3, 0.25);
        break;
      case 'freeze':
        [1320, 1760, 2093, 2637].forEach((f, i) => this.tone(out, 'sine', f * p, f * p * 1.01, 0.8, 0.12, i * 0.03));
        this.noise(out, 0.6, 'highpass', 5000, 9000, 0.5, 0.25, 0.02);
        break;
      case 'wind':
        this.noise(out, 1.2, 'bandpass', 300 * p, 900 * p, 0.8, 0.5, 0.2);
        break;
      case 'grow':
        [523, 659, 784, 1046].forEach((f, i) => this.tone(out, 'triangle', f * p, f * p, 0.5, 0.15, i * 0.07));
        break;
      case 'rewind':
        this.tone(out, 'sawtooth', 800 * p, 120, 0.7, 0.12);
        this.noise(out, 0.7, 'bandpass', 3000, 300, 2, 0.2);
        break;
      case 'debris':
        for (let i = 0; i < 4; i++) this.noise(out, 0.15 + Math.random() * 0.2, 'bandpass', 600 + Math.random() * 900, 300, 2, 0.25);
        break;
      case 'magic':
        [880, 1175, 1568].forEach((f, i) => this.tone(out, 'sine', f * p, f * p * 1.5, 0.35, 0.1, i * 0.04));
        break;
      case 'ui-tick':
        this.tone(out, 'triangle', 1200, 1100, 0.06, 0.12);
        break;
      case 'ui-confirm':
        this.tone(out, 'triangle', 660, 660, 0.08, 0.15);
        this.tone(out, 'triangle', 990, 990, 0.12, 0.15, 0.06);
        break;
      case 'engage':
        this.tone(out, 'sine', 440, 880, 0.25, 0.2);
        break;
      case 'hurt':
        this.tone(out, 'square', 220, 90, 0.25, 0.25);
        this.noise(out, 0.2, 'lowpass', 1500, 300, 1, 0.4);
        break;
      case 'ward':
        this.tone(out, 'sine', 300 * p, 600 * p, 0.4, 0.25);
        this.tone(out, 'sine', 450 * p, 900 * p, 0.4, 0.15);
        break;
      case 'vortex':
        this.noise(out, 1.5, 'bandpass', 200, 600, 3, 0.4, 0.3);
        break;
      case 'charge':
        // colpo singolo di carica: due note morbide che salgono
        this.tone(out, 'sine', 330 * p, 495 * p, 0.35, 0.07);
        this.tone(out, 'sine', 495 * p, 660 * p, 0.3, 0.04, 0.06);
        break;
      // ── upgrade ──
      case 'domain-open':
        // sottofondo che sale, accordo che si apre, soffio che si gonfia
        this.tone(out, 'sine', 55 * p, 110 * p, 1.6, 0.7);
        [220, 277, 330, 440].forEach((f, i) => this.tone(out, 'triangle', f * p, f * p * 1.5, 1.2, 0.09, 0.08 + i * 0.07));
        this.noise(out, 1.4, 'bandpass', 200, 2400, 1.2, 0.35, 0.5);
        break;
      case 'domain-clash':
        // due toni vicini che battono: la tensione dello scontro
        this.tone(out, 'sawtooth', 110 * p, 112 * p, 1.4, 0.12);
        this.tone(out, 'sawtooth', 116 * p, 114 * p, 1.4, 0.12);
        this.noise(out, 1.4, 'bandpass', 300, 900, 3, 0.35, 0.2);
        break;
      case 'domain-break':
        this.noise(out, 0.6, 'highpass', 7000, 1200, 0.8, 0.8, 0.002);
        for (let i = 0; i < 6; i++) this.tone(out, 'triangle', (1800 + Math.random() * 2400) * p, 600, 0.25 + Math.random() * 0.35, 0.06, i * 0.05);
        this.tone(out, 'sine', 90 * p, 40, 0.8, 0.5);
        break;
      case 'spark':
        // schiocco secco + scintillio acuto
        this.noise(out, 0.18, 'highpass', 8000, 3000, 0.7, 0.9, 0.001);
        [1568, 2093, 3136].forEach((f, i) => this.tone(out, 'sine', f * p, f * p * 1.2, 0.35, 0.09, i * 0.02));
        this.tone(out, 'sine', 160 * p, 45, 0.35, 0.6);
        break;
      case 'punch-light':
        this.noise(out, 0.12, 'lowpass', 2200 * p, 300, 0.8, 0.5, 0.002);
        break;
      case 'punch-heavy':
        this.tone(out, 'sine', 120 * p, 40, 0.35, 0.7);
        this.noise(out, 0.3, 'lowpass', 2600 * p, 200, 0.8, 0.6, 0.002);
        break;
      case 'chant-step':
        this.tone(out, 'sine', 523 * p, 523 * p, 0.6, 0.14);
        this.tone(out, 'sine', 784 * p, 784 * p, 0.5, 0.07, 0.02);
        break;
      case 'reflect':
        this.tone(out, 'sine', 900 * p, 300 * p, 0.3, 0.2);
        this.noise(out, 0.3, 'bandpass', 3000, 800, 1.5, 0.4, 0.002);
        break;
      case 'dash':
        this.noise(out, 0.25, 'bandpass', 900 * p, 2600 * p, 1, 0.4, 0.02);
        break;
      case 'land':
        this.noise(out, 0.15, 'lowpass', 800, 150, 0.7, 0.4, 0.003);
        break;
      case 'heal':
        [392, 523, 659].forEach((f, i) => this.tone(out, 'sine', f * p, f * p, 0.7, 0.08, i * 0.09));
        break;
    }
  }

  /** Suono continuo (carica, vento, vortice) con intensità regolabile. */
  loop(kind: 'charge' | 'wind' | 'vortex', position?: { x: number; y: number; z: number }): LoopHandle {
    if (!this.ctx || this.muted) return { setIntensity: () => {}, stop: () => {} };
    const ctx = this.ctx;
    const out = this.out({ position, volume: 0 });
    const g = out as GainNode;
    let src: AudioScheduledSourceNode;
    let freqParam: AudioParam;
    const extra: AudioScheduledSourceNode[] = [];
    let chargeMix: GainNode | null = null;
    let follow: ((hz: number) => void) | null = null;
    if (kind === 'charge') {
      // carica morbida: due seni (fondamentale e quinta, appena scordati) con un tremolo lento e un filo
      // di armonico alto, tutto dentro un passa-basso. Sale di poco con la carica, senza ronzii.
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 1800;
      f.Q.value = 0.3;
      const mix = ctx.createGain();
      mix.gain.value = 1;
      mix.connect(f).connect(g);
      chargeMix = mix;
      const root = ctx.createOscillator();
      root.type = 'sine';
      root.frequency.value = 330;
      const fifth = ctx.createOscillator();
      fifth.type = 'sine';
      fifth.frequency.value = 330 * 1.5;
      fifth.detune.value = 6;
      const air = ctx.createOscillator();
      air.type = 'triangle';
      air.frequency.value = 330 * 4;
      const fifthGain = ctx.createGain();
      fifthGain.gain.value = 0.5;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.06;
      root.connect(mix);
      fifth.connect(fifthGain).connect(mix);
      air.connect(airGain).connect(mix);
      const trem = ctx.createOscillator();
      trem.frequency.value = 5.5;
      const tremDepth = ctx.createGain();
      tremDepth.gain.value = 0.18;
      trem.connect(tremDepth).connect(mix.gain);
      extra.push(fifth, air, trem);
      for (const e of extra) e.start();
      src = root;
      freqParam = root.frequency;
      // quinta e armonico: si spostano insieme alla fondamentale
      follow = (hz: number) => {
        const t = ctx.currentTime;
        fifth.frequency.setTargetAtTime(hz * 1.5, t, 0.12);
        air.frequency.setTargetAtTime(hz * 4, t, 0.12);
      };
    } else {
      const n = ctx.createBufferSource();
      n.buffer = this.noiseBuf;
      n.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = kind === 'vortex' ? 2 : 0.8;
      f.frequency.value = kind === 'vortex' ? 250 : 500;
      n.connect(f).connect(g);
      src = n;
      freqParam = f.frequency;
    }
    src.start();
    this.voices++;
    const base = freqParam.value;
    let stopped = false;
    return {
      setIntensity: (v) => {
        if (stopped) return;
        const t = ctx.currentTime;
        const k = Math.min(1, v);
        if (chargeMix) {
          // più piano e più lento della vecchia carica: sale di una quinta circa e arriva a volume moderato
          g.gain.setTargetAtTime(0.11 * (0.35 + 0.65 * k), t, 0.12);
          const f = base * (1 + k * 0.5);
          freqParam.setTargetAtTime(f, t, 0.12);
          follow?.(f);
          return;
        }
        g.gain.setTargetAtTime(0.25 * k, t, 0.05);
        freqParam.setTargetAtTime(base * (1 + v * 1.5), t, 0.05);
      },
      stop: () => {
        if (stopped) return;
        stopped = true;
        const t = ctx.currentTime;
        g.gain.setTargetAtTime(0, t, chargeMix ? 0.09 : 0.06);
        src.stop(t + 0.5);
        for (const e of extra) e.stop(t + 0.5);
        this.voices--;
      },
    };
  }
}
