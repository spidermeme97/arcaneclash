// Testa (Face Landmarker) e braccia (Pose Landmarker lite) dalla STESSA webcam delle mani: niente seconda
// richiesta della fotocamera, si legge lo stesso <video>. Tutto resta sul dispositivo.
//
// Costo: le mani restano la priorità. Per ogni immagine della webcam gira al massimo UN modello del corpo,
// a turno (testa, braccia, testa…), quindi con entrambi attivi ognuno va a ~15 Hz su una webcam a 30 fps.
// Se il tracciamento delle mani è già lento (`busy()`), il corpo salta un'immagine su due.
import { FaceLandmarker, FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import { ARM_POINTS, type BodyDebug, type BodyFrame, type BodySource, type BodySourceStats, type HeadPose } from './source';
import { headPoseFromFace } from './headPose';
import { log } from '../../kernel/log';

const MODELS = 'https://storage.googleapis.com/mediapipe-models';
const REMOTE_FACE = `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`;
const REMOTE_POSE = `${MODELS}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`;

/** indici del Pose Landmarker (33 punti) usati per le braccia, nell'ordine di ARM (source.ts) */
const POSE_IDX = [11, 12, 13, 14, 15, 16] as const;

type Fileset = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;
type VideoFrameMeta = { presentedFrames: number };

export interface MediaPipeBodyOptions {
  face: boolean;
  pose: boolean;
  /** true quando le mani sono già lente: il corpo salta metà delle immagini */
  busy?: () => boolean;
}

export class MediaPipeBodySource implements BodySource {
  readonly stats: BodySourceStats = { faceHz: 0, poseHz: 0, faceMs: 0, poseMs: 0, delegate: 'GPU' };
  private face: FaceLandmarker | null = null;
  private pose: PoseLandmarker | null = null;
  private running = false;
  private turn = 0;
  private skip = false;
  private lastTs = -1;
  private faceN = 0;
  private poseN = 0;
  private hzStart = 0;
  private freshFace = false;
  private freshPose = false;
  // buffer riusati: il frame consegnato è sempre lo stesso oggetto
  private readonly headBuf: HeadPose = { yaw: 0, pitch: 0, roll: 0, gazeYaw: 0, gazePitch: 0 };
  private readonly armsBuf = new Float32Array(ARM_POINTS * 3);
  private readonly facePts = new Float32Array(478 * 3);
  readonly debug: BodyDebug = { face: this.facePts, faceOk: false, arms: this.armsBuf, armsOk: false, armsT: 0 };
  private readonly faceFrame: BodyFrame = { t: 0, kind: 'face', head: null, arms: null };
  private readonly poseFrame: BodyFrame = { t: 0, kind: 'pose', head: null, arms: null };
  private readonly onFrame = () => this.process();

  constructor(private video: HTMLVideoElement, private opts: MediaPipeBodyOptions) {}

  async start(): Promise<void> {
    const base = import.meta.env.BASE_URL;
    const fileset = await FilesetResolver.forVisionTasks(`${base}mediapipe/wasm`);
    if (this.opts.face) this.face = await this.withFallback((d) => this.createFace(fileset, d, `${base}models/face_landmarker.task`));
    if (this.opts.pose) this.pose = await this.withFallback((d) => this.createPose(fileset, d, `${base}models/pose_landmarker_lite.task`));
    this.running = true;
    this.hzStart = performance.now();
    this.schedule();
    log.info('body', `testa ${this.face ? 'sì' : 'no'}, braccia ${this.pose ? 'sì' : 'no'} (${this.stats.delegate})`);
  }

  private async withFallback<T>(make: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> {
    try {
      return await make(this.stats.delegate === 'CPU' ? 'CPU' : 'GPU');
    } catch (err) {
      if (this.stats.delegate === 'CPU') throw err;
      log.warn('body', 'delegate GPU non disponibile, uso CPU', err);
      this.stats.delegate = 'CPU';
      return make('CPU');
    }
  }

  private async createFace(fileset: Fileset, delegate: 'GPU' | 'CPU', local: string): Promise<FaceLandmarker> {
    return FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: (await exists(local)) ? local : REMOTE_FACE, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      minFaceDetectionConfidence: 0.5,
      minFacePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }

  private async createPose(fileset: Fileset, delegate: 'GPU' | 'CPU', local: string): Promise<PoseLandmarker> {
    return PoseLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: (await exists(local)) ? local : REMOTE_POSE, delegate },
      runningMode: 'VIDEO',
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minPosePresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
  }

  private schedule(): void {
    if (!this.running) return;
    const v = this.video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: (now: number, meta: VideoFrameMeta) => void) => number };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(this.onFrame);
    else requestAnimationFrame(this.onFrame);
  }

  private process(): void {
    if (!this.running) return;
    const v = this.video;
    // mani lente: un'immagine sì e una no
    const busy = this.opts.busy?.() ?? false;
    this.skip = busy ? !this.skip : false;
    if (v.readyState >= 2 && !this.skip) {
      let ts = performance.now();
      if (ts <= this.lastTs) ts = this.lastTs + 1;
      this.lastTs = ts;
      const useFace = this.face && (!this.pose || this.turn % 2 === 0);
      this.turn++;
      try {
        if (useFace) this.runFace(v, ts);
        else if (this.pose) this.runPose(v, ts);
      } catch (err) {
        log.warn('body', 'inferenza fallita su un frame', err);
      }
      const now = performance.now();
      if (now - this.hzStart > 1000) {
        const secs = (now - this.hzStart) / 1000;
        this.stats.faceHz = this.faceN / secs;
        this.stats.poseHz = this.poseN / secs;
        this.faceN = 0;
        this.poseN = 0;
        this.hzStart = now;
      }
    }
    this.schedule();
  }

  private runFace(v: HTMLVideoElement, ts: number): void {
    const t0 = performance.now();
    const res = this.face!.detectForVideo(v, ts);
    this.stats.faceMs = this.stats.faceMs * 0.9 + (performance.now() - t0) * 0.1;
    this.faceN++;
    const lm = res.faceLandmarks[0];
    const f = this.faceFrame;
    f.t = ts;
    if (lm && lm.length >= 468) {
      const p = this.facePts;
      const n = Math.min(478, lm.length);
      for (let i = 0; i < n; i++) {
        const q = lm[i]!;
        p[i * 3] = q.x;
        p[i * 3 + 1] = q.y;
        p[i * 3 + 2] = q.z;
      }
      f.head = headPoseFromFace(n >= 478 ? p : p.subarray(0, n * 3), (v.videoWidth || 640) / (v.videoHeight || 480), this.headBuf);
      this.debug.faceOk = true;
    } else {
      f.head = null;
      this.debug.faceOk = false;
    }
    this.freshFace = true;
  }

  private runPose(v: HTMLVideoElement, ts: number): void {
    const t0 = performance.now();
    const res = this.pose!.detectForVideo(v, ts);
    this.stats.poseMs = this.stats.poseMs * 0.9 + (performance.now() - t0) * 0.1;
    this.poseN++;
    const lm = res.landmarks[0];
    const f = this.poseFrame;
    f.t = ts;
    if (lm) {
      const a = this.armsBuf;
      for (let k = 0; k < POSE_IDX.length; k++) {
        const q = lm[POSE_IDX[k]!];
        a[k * 3] = q?.x ?? 0;
        a[k * 3 + 1] = q?.y ?? 0;
        a[k * 3 + 2] = q?.visibility ?? 0;
      }
      f.arms = a;
      this.debug.armsOk = true;
      this.debug.armsT = ts;
    } else {
      f.arms = null;
      this.debug.armsOk = false;
    }
    this.freshPose = true;
  }

  poll(): BodyFrame | null {
    if (this.freshFace) {
      this.freshFace = false;
      return this.faceFrame;
    }
    if (this.freshPose) {
      this.freshPose = false;
      return this.poseFrame;
    }
    return null;
  }

  stop(): void {
    this.running = false;
    this.face?.close();
    this.pose?.close();
    this.face = null;
    this.pose = null;
  }
}

async function exists(url: string): Promise<boolean> {
  try {
    const r = await fetch(url, { method: 'HEAD' });
    return r.ok && !(r.headers.get('content-type') ?? '').includes('text/html');
  } catch {
    return false;
  }
}
