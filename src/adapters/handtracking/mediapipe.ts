// Sorgente mani da webcam con MediaPipe Hand Landmarker. Tutto resta sul dispositivo:
// nessun frame viene inviato o salvato.
//
// Nota di architettura: l'inferenza gira sul thread principale con back-pressure (un frame alla volta,
// i frame in eccesso si scartano). Lo spostamento in un Web Worker è il passo successivo previsto dal PRD:
// basta una nuova classe che implementi HandSource, il resto del gioco non cambia.
//
// Luce: l'esposizione si regola SULLA MANO. A ogni frame si misura la luminosità nel riquadro attorno
// alla mano e l'immagine passa al riconoscimento schiarita (o scurita) perché la mano si veda: davanti a
// uno sfondo chiaro la mano è una sagoma scura e va schiarita, anche se lo sfondo si brucia. Senza mano
// (o persa da più di 1 s) si misura l'immagine intera due volte al secondo. Si chiede anche alla webcam di non
// scendere sotto i 15 fps: al buio molte allungano l'esposizione e arrivano a 7,5 fps, con la mano mossa.
import { FilesetResolver, HandLandmarker, type HandLandmarkerResult } from '@mediapipe/tasks-vision';
import { HandSourceFailure, type HandFrame, type HandSource, type HandSourceStats, type Handedness, type WebcamExposure } from './source';
import { HAND_TARGET, MIN_HAND_GAIN, autoGain, handRoi, type Roi } from './lowLight';
import { log } from '../../kernel/log';
import type { BodyDebug } from '../bodytracking/source';
import { rescueCrop, wristsToRescue, type RescueCrop } from './rescue';

/** lato del ritaglio passato al recupero (pixel) */
const RESCUE_SIZE = 256;
/** braccia più vecchie di così (ms) non si usano per il recupero */
const RESCUE_MAX_AGE = 250;

const REMOTE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/** ogni quanto (ms) misurare la luminosità */
const LIGHT_EVERY_MS = 500;
/** miniatura per la misura della luminosità */
const LIGHT_W = 32;
const LIGHT_H = 24;
/** per quanto (ms) dopo averla persa si continua a esporre sull'ultima zona della mano (per ritrovarla) */
const ROI_MEMORY_MS = 1000;
/**
 * Tempo di posa con l'esposizione fissa, in unità da 100 µs (Image Capture): 1/25 s. La webcam resta a
 * ~25 fps e la mano non si sfoca nei movimenti; l'immagine più scura la compensa il guadagno sulla mano.
 */
const FIXED_EXPOSURE_TIME = 400;

/** Controlli di esposizione delle webcam (Image Capture): non ancora nei tipi DOM di TypeScript. */
interface ExposureCapabilities {
  exposureMode?: string[];
  exposureTime?: { min: number; max: number; step?: number };
}
type ExposureConstraints = MediaTrackConstraintSet & { exposureMode?: string; exposureTime?: number };

export interface MediaPipeOptions {
  numHands?: number;
  /** esposizione iniziale della webcam */
  exposure?: WebcamExposure;
  width?: number;
  height?: number;
}

type VideoFrameMeta = { presentedFrames: number };

export class MediaPipeHandSource implements HandSource {
  readonly kind = 'camera' as const;
  video: HTMLVideoElement | null = null;
  readonly stats: HandSourceStats = { hz: 0, inferenceMs: 0, delegate: 'GPU', cameraHz: 0, light: 0, gain: 1, camera: '' };

  private landmarker: HandLandmarker | null = null;
  private stream: MediaStream | null = null;
  private latest: HandFrame | null = null;
  private fresh = false;
  private running = false;
  private lastTs = -1;
  private frames = 0;
  private hzWindowStart = 0;
  private slowSince = 0;
  private numHands: number;
  // fotogrammi della webcam (anche quelli saltati) per misurarne la frequenza reale
  private camFramesStart = -1;
  private camFramesLast = 0;
  // pre-elaborazione per la poca luce
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private lightCtx: CanvasRenderingContext2D | null = null;
  private lastLightAt = 0;
  private appliedGain = 1;
  /** zona della mano nell'ultimo frame in cui è stata vista */
  private readonly roi: Roi = { x0: 0, y0: 0, x1: 1, y1: 1 };
  private roiAt = -Infinity;
  private readonly roiImages: Float32Array[] = [];
  /** braccia viste dal corpo (se attivo): servono a ritrovare le mani perse */
  rescueHint: (() => BodyDebug | null | undefined) | null = null;
  private rescuer: HandLandmarker | null = null;
  private rescuerState: 'none' | 'loading' | 'ready' | 'failed' = 'none';
  private fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>> | null = null;
  private modelPath = '';
  private rescueCanvas: HTMLCanvasElement | null = null;
  private rescueCtx: CanvasRenderingContext2D | null = null;
  private readonly rescueWrists: number[] = [];
  private readonly rescueHands = new Float32Array(8);
  private readonly crop: RescueCrop = { x: 0, y: 0, side: 0 };
  private rescueTurn = 0;
  private readonly onFrame = (_now: number, meta: VideoFrameMeta) => this.process(meta.presentedFrames);
  private readonly onRaf = () => this.process(-1);

  constructor(private opts: MediaPipeOptions = {}) {
    this.numHands = opts.numHands ?? 2;
  }

  async start(): Promise<void> {
    if (!window.isSecureContext) {
      throw new HandSourceFailure('insecure-context', 'La webcam richiede HTTPS o localhost');
    }
    const video0: MediaTrackConstraints = {
      width: { ideal: this.opts.width ?? 640 },
      height: { ideal: this.opts.height ?? 480 },
      facingMode: 'user',
    };
    try {
      // prima con un minimo di 15 fps (mano meno mossa al buio); se la webcam non lo accetta, senza minimo
      this.stream = await navigator.mediaDevices
        .getUserMedia({ video: { ...video0, frameRate: { ideal: 30, min: 15 } }, audio: false })
        .catch((err: unknown) => {
          if ((err as DOMException)?.name !== 'OverconstrainedError') throw err;
          return navigator.mediaDevices.getUserMedia({ video: { ...video0, frameRate: { ideal: 30 } }, audio: false });
        });
    } catch (err) {
      const name = (err as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new HandSourceFailure('permission-denied', 'Permesso webcam negato');
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new HandSourceFailure('no-camera', 'Nessuna webcam trovata');
      if (name === 'NotReadableError' || name === 'AbortError') throw new HandSourceFailure('camera-busy', 'La webcam è usata da un\'altra applicazione');
      throw new HandSourceFailure('unknown', String(err));
    }
    const track = this.stream.getVideoTracks()[0];
    this.stats.camera = track?.label || 'webcam';
    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.srcObject = this.stream;
    await video.play();
    this.video = video;
    this.stats.width = video.videoWidth;
    this.stats.height = video.videoHeight;
    await this.setExposure(this.opts.exposure ?? 'fixed');
    this.setupLowLight(video);

    try {
      const base = import.meta.env.BASE_URL;
      const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
      const modelPath = (await this.localModelExists(`${base}models/hand_landmarker.task`))
        ? `${base}models/hand_landmarker.task`
        : REMOTE_MODEL;
      this.fileset = fileset;
      this.modelPath = modelPath;
      this.landmarker = await this.create(fileset, modelPath, 'GPU').catch(async (err) => {
        log.warn('hands', 'delegate GPU non disponibile, uso CPU', err);
        this.stats.delegate = 'CPU';
        return this.create(fileset, modelPath, 'CPU');
      });
    } catch (err) {
      this.stop();
      throw new HandSourceFailure('model-failed', `Impossibile caricare il modello: ${String(err)}`);
    }
    this.running = true;
    this.hzWindowStart = performance.now();
    this.schedule();
    log.info('hands', `tracking avviato (${this.stats.delegate}, ${video.videoWidth}×${video.videoHeight}, ${this.stats.camera})`);
  }

  /**
   * Esposizione fissa: tempo di posa corto deciso dal gioco, così al buio la webcam non rallenta e non
   * "respira" passando da uno sfondo scuro a uno chiaro. Se la webcam non lo permette resta automatica.
   */
  async setExposure(mode: WebcamExposure): Promise<boolean> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track || typeof track.getCapabilities !== 'function') {
      this.stats.exposure = mode === 'fixed' ? 'unsupported' : 'auto';
      return mode === 'auto';
    }
    const caps = track.getCapabilities() as MediaTrackCapabilities & ExposureCapabilities;
    try {
      if (mode === 'fixed') {
        const range = caps.exposureTime;
        if (!caps.exposureMode?.includes('manual') || !range) {
          this.stats.exposure = 'unsupported';
          log.info('hands', "la webcam non permette l'esposizione manuale: resta automatica");
          return false;
        }
        const time = Math.min(range.max, Math.max(range.min, FIXED_EXPOSURE_TIME));
        const c: ExposureConstraints = { exposureMode: 'manual', exposureTime: time };
        await track.applyConstraints({ advanced: [c] });
        this.stats.exposure = 'fixed';
        log.info('hands', `esposizione fissa: ${(time / 10).toFixed(1)} ms`);
        return true;
      }
      if (caps.exposureMode?.includes('continuous')) {
        const c: ExposureConstraints = { exposureMode: 'continuous' };
        await track.applyConstraints({ advanced: [c] });
      }
      this.stats.exposure = 'auto';
      return true;
    } catch (err) {
      log.warn('hands', 'impostazione esposizione rifiutata dalla webcam', err);
      this.stats.exposure = mode === 'fixed' ? 'unsupported' : 'auto';
      return false;
    }
  }

  private setupLowLight(video: HTMLVideoElement): void {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    const small = document.createElement('canvas');
    small.width = LIGHT_W;
    small.height = LIGHT_H;
    this.lightCtx = small.getContext('2d', { willReadFrequently: true });
  }

  /**
   * Misura la luminosità media (0..1) su una miniatura e aggiorna il guadagno: a ogni frame sulla zona
   * della mano se si sa dov'è, altrimenti sull'immagine intera due volte al secondo.
   */
  private measureLight(v: HTMLVideoElement, now: number): void {
    const lc = this.lightCtx;
    if (!lc) return;
    const onHand = now - this.roiAt < ROI_MEMORY_MS;
    if (!onHand && now - this.lastLightAt < LIGHT_EVERY_MS) return;
    this.lastLightAt = now;
    if (onHand) {
      const vw = v.videoWidth || 640;
      const vh = v.videoHeight || 480;
      const r = this.roi;
      const sw = Math.max(8, (r.x1 - r.x0) * vw);
      const sh = Math.max(8, (r.y1 - r.y0) * vh);
      lc.drawImage(v, r.x0 * vw, r.y0 * vh, sw, sh, 0, 0, LIGHT_W, LIGHT_H);
    } else {
      lc.drawImage(v, 0, 0, LIGHT_W, LIGHT_H);
    }
    const d = lc.getImageData(0, 0, LIGHT_W, LIGHT_H).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i]! + 0.587 * d[i + 1]! + 0.114 * d[i + 2]!;
    const light = sum / (LIGHT_W * LIGHT_H * 255);
    this.stats.light = light;
    const g = onHand ? autoGain(light, this.appliedGain, MIN_HAND_GAIN, HAND_TARGET) : autoGain(light, this.appliedGain);
    if (g !== this.appliedGain && this.ctx) {
      this.appliedGain = g;
      // filtro impostato solo quando il guadagno cambia (niente stringhe nuove a ogni frame)
      this.ctx.filter = g > 1 ? `brightness(${g.toFixed(2)}) contrast(1.15)` : g < 1 ? `brightness(${g.toFixed(2)})` : 'none';
    }
    this.stats.gain = this.appliedGain;
  }

  /** Dopo ogni riconoscimento: dove sta la mano (la più grande), per esporre su di lei il frame dopo. */
  private trackRoi(frame: HandFrame, now: number): void {
    const imgs = this.roiImages;
    imgs.length = 0;
    for (const h of frame.hands) imgs.push(h.image);
    if (handRoi(imgs, this.roi)) this.roiAt = now;
  }

  private create(fileset: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>, modelAssetPath: string, delegate: 'GPU' | 'CPU'): Promise<HandLandmarker> {
    return HandLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'VIDEO',
      numHands: this.numHands,
      // Una mano NUOVA deve essere convincente (sfondi disordinati: poster, felpe, mobili). Una mano GIÀ
      // seguita invece si tiene anche quando è mossa o vista male: con soglie di presenza e tracciamento più
      // basse MediaPipe continua a seguirla dal frame prima invece di perderla e ricercarla da zero sull'immagine
      // intera (più lento e meno affidabile proprio mentre si apre il pugno). I falsi positivi li scarta
      // comunque HandInput (dimensione e punteggio, vedi isGhost).
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.4,
      minTrackingConfidence: 0.4,
    });
  }

  private async localModelExists(url: string): Promise<boolean> {
    try {
      const r = await fetch(url, { method: 'HEAD' });
      const type = r.headers.get('content-type') ?? '';
      return r.ok && !type.includes('text/html');
    } catch {
      return false;
    }
  }

  private schedule(): void {
    const v = this.video;
    if (!this.running || !v) return;
    if ('requestVideoFrameCallback' in v) {
      v.requestVideoFrameCallback(this.onFrame);
    } else {
      requestAnimationFrame(this.onRaf);
    }
  }

  private process(presentedFrames: number): void {
    if (!this.running || !this.video || !this.landmarker) return;
    const v = this.video;
    if (presentedFrames >= 0) {
      if (this.camFramesStart < 0) this.camFramesStart = presentedFrames;
      this.camFramesLast = presentedFrames;
    }
    if (v.readyState >= 2) {
      let ts = performance.now();
      if (ts <= this.lastTs) ts = this.lastTs + 1; // timestamp monotono obbligatorio
      this.lastTs = ts;
      this.measureLight(v, ts);
      const t0 = performance.now();
      let res: HandLandmarkerResult | null = null;
      try {
        if (this.appliedGain !== 1 && this.ctx && this.canvas) {
          this.ctx.drawImage(v, 0, 0, this.canvas.width, this.canvas.height);
          res = this.landmarker.detectForVideo(this.canvas, ts);
        } else {
          res = this.landmarker.detectForVideo(v, ts);
        }
      } catch (err) {
        log.warn('hands', 'inferenza fallita su un frame', err);
      }
      const ms = performance.now() - t0;
      this.stats.inferenceMs = this.stats.inferenceMs * 0.9 + ms * 0.1;
      if (res) {
        this.latest = this.convert(res, ts);
        this.rescue(this.appliedGain !== 1 && this.canvas ? this.canvas : v, this.latest, ts);
        this.fresh = true;
        this.trackRoi(this.latest, ts);
      }
      this.frames++;
      const now = performance.now();
      if (now - this.hzWindowStart > 1000) {
        const secs = (now - this.hzWindowStart) / 1000;
        this.stats.hz = this.frames / secs;
        if (this.camFramesStart >= 0) this.stats.cameraHz = (this.camFramesLast - this.camFramesStart) / secs;
        this.camFramesStart = this.camFramesLast;
        this.frames = 0;
        this.hzWindowStart = now;
      }
      this.adapt(now);
    }
    this.schedule();
  }

  /**
   * Degradazione adattiva: se l'inferenza è molto lenta e a lungo, traccia una sola mano.
   * Soglia alta: con due mani si gioca con lo scudo, perderle costa più di qualche ms di latenza.
   */
  private adapt(now: number): void {
    if (this.stats.inferenceMs > 55 && this.numHands > 1) {
      if (!this.slowSince) this.slowSince = now;
      if (now - this.slowSince > 4000) {
        this.numHands = 1;
        void this.landmarker?.setOptions({ numHands: 1 });
        log.warn('hands', 'inferenza lenta: passo a una sola mano');
      }
    } else {
      this.slowSince = 0;
    }
  }

  /**
   * Mano persa ma polso visto dal corpo: si cerca la mano in un ritaglio ingrandito attorno al polso
   * (vedi rescue.ts). Al più un tentativo per immagine, a turno tra i due polsi.
   */
  private rescue(img: HTMLVideoElement | HTMLCanvasElement, frame: HandFrame, ts: number): void {
    const dbg = this.rescueHint?.();
    if (!dbg?.armsOk || ts - dbg.armsT > RESCUE_MAX_AGE || frame.hands.length >= this.numHands) return;
    const vw = (img as HTMLVideoElement).videoWidth || img.width;
    const vh = (img as HTMLVideoElement).videoHeight || img.height;
    if (!vw || !vh) return;
    const hw = this.rescueHands;
    const n = Math.min(4, frame.hands.length);
    for (let i = 0; i < n; i++) {
      hw[i * 2] = frame.hands[i]!.image[0]!;
      hw[i * 2 + 1] = frame.hands[i]!.image[1]!;
    }
    const todo = wristsToRescue(dbg.arms, hw, n, vw / vh, this.rescueWrists);
    if (!todo.length) return;
    if (this.rescuerState === 'none') {
      this.rescuerState = 'loading';
      void this.createRescuer();
      return;
    }
    if (this.rescuerState !== 'ready' || !this.rescuer || !this.rescueCtx) return;
    const wr = todo[this.rescueTurn++ % todo.length]!;
    const c = rescueCrop(dbg.arms, wr, vw, vh, this.crop);
    const t0 = performance.now();
    try {
      this.rescueCtx.drawImage(img, c.x, c.y, c.side, c.side, 0, 0, RESCUE_SIZE, RESCUE_SIZE);
      const res = this.rescuer.detect(this.rescueCanvas!);
      const lm = res.landmarks[0];
      const cat = res.handedness[0]?.[0];
      if (lm && cat && cat.score >= 0.6) {
        const one = this.convert(res, ts).hands[0]!;
        // dal ritaglio all'immagine intera
        for (let k = 0; k < 21; k++) {
          one.image[k * 3] = (c.x + one.image[k * 3]! * c.side) / vw;
          one.image[k * 3 + 1] = (c.y + one.image[k * 3 + 1]! * c.side) / vh;
          one.image[k * 3 + 2] = (one.image[k * 3 + 2]! * c.side) / vw;
        }
        frame.hands.push(one);
        this.stats.rescued = (this.stats.rescued ?? 0) + 1;
      }
    } catch (err) {
      log.warn('hands', 'recupero fallito su un frame', err);
    }
    this.stats.rescueMs = (this.stats.rescueMs ?? 0) * 0.9 + (performance.now() - t0) * 0.1;
  }

  private async createRescuer(): Promise<void> {
    if (!this.fileset) return;
    try {
      this.rescuer = await HandLandmarker.createFromOptions(this.fileset, {
        baseOptions: { modelAssetPath: this.modelPath, delegate: this.stats.delegate === 'CPU' ? 'CPU' : 'GPU' },
        runningMode: 'IMAGE',
        numHands: 1,
        minHandDetectionConfidence: 0.5,
        minHandPresenceConfidence: 0.5,
      });
      const c = document.createElement('canvas');
      c.width = RESCUE_SIZE;
      c.height = RESCUE_SIZE;
      this.rescueCanvas = c;
      this.rescueCtx = c.getContext('2d');
      this.rescuerState = 'ready';
      log.info('hands', 'recupero delle mani dal corpo pronto');
    } catch (err) {
      this.rescuerState = 'failed';
      log.warn('hands', 'recupero delle mani non disponibile', err);
    }
  }

  private convert(res: HandLandmarkerResult, t: number): HandFrame {
    const hands = res.landmarks.map((lm, i) => {
      const image = new Float32Array(63);
      const world = new Float32Array(63);
      const wl = res.worldLandmarks[i] ?? [];
      for (let k = 0; k < 21; k++) {
        const p = lm[k];
        const w = wl[k];
        if (p) {
          image[k * 3] = p.x;
          image[k * 3 + 1] = p.y;
          image[k * 3 + 2] = p.z;
        }
        if (w) {
          world[k * 3] = w.x;
          world[k * 3 + 1] = w.y;
          world[k * 3 + 2] = w.z;
        }
      }
      const cat = res.handedness[i]?.[0];
      // La documentazione di MediaPipe dice che la lateralità suppone un'immagine specchiata, ma con
      // @mediapipe/tasks-vision sul frame originale della webcam l'etichetta è già la mano reale
      // (verificato su sessioni registrate: la destra arriva come "Right"). Alcune webcam specchiano
      // da sole l'immagine: HandInput se ne accorge con due mani e il profilo della webcam lo ricorda.
      return {
        handedness: (cat?.categoryName === 'Left' ? 'Left' : 'Right') as Handedness,
        score: cat?.score ?? 0,
        image,
        world,
      };
    });
    return { t, hands };
  }

  poll(): HandFrame | null {
    if (!this.fresh) return null;
    this.fresh = false;
    return this.latest;
  }

  stop(): void {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.landmarker?.close();
    this.landmarker = null;
    this.rescuer?.close();
    this.rescuer = null;
    this.rescuerState = 'none';
    this.video = null;
    this.canvas = null;
    this.ctx = null;
    this.lightCtx = null;
  }
}
