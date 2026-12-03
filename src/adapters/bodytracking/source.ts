// Contratto delle sorgenti "corpo": testa (Face Landmarker) e braccia (Pose Landmarker) dalla stessa webcam
// delle mani. Come per le mani, il resto del gioco non sa se arrivano dalla webcam o da una registrazione.

/** Angoli della testa in radianti. gazeYaw/gazePitch: dove guardano gli occhi rispetto alla testa (stessa convenzione, stima grezza). yaw > 0 = il giocatore gira la testa alla SUA sinistra; pitch > 0 = guarda in su; roll > 0 = inclina verso la sua sinistra. */
export interface HeadPose {
  yaw: number;
  pitch: number;
  roll: number;
  gazeYaw: number;
  gazePitch: number;
}

/** Punti delle braccia nel buffer `arms` (ognuno x, y, visibilità; immagine NON specchiata, 0..1). */
export const ARM = { lShoulder: 0, rShoulder: 1, lElbow: 2, rElbow: 3, lWrist: 4, rWrist: 5 } as const;
export const ARM_POINTS = 6;

export interface BodyFrame {
  /** ms, monotono */
  t: number;
  /** quale modello ha prodotto questo frame: i due girano a turno, quindi ogni frame porta solo testa o solo braccia */
  kind: 'face' | 'pose';
  /** testa (solo kind 'face'), null se il viso non è stato visto */
  head: HeadPose | null;
  /** braccia ARM_POINTS × 3 (solo kind 'pose'), null se il corpo non è stato visto */
  arms: Float32Array | null;
}

export interface BodySourceStats {
  /** riconoscimenti al secondo di testa e corpo */
  faceHz: number;
  poseHz: number;
  faceMs: number;
  poseMs: number;
  delegate: 'GPU' | 'CPU' | 'replay';
}

/** Ultimi punti visti, per il disegno di debug sull'anteprima della webcam (immagine NON specchiata). */
export interface BodyDebug {
  /** 478 punti × (x, y, z) del viso; valido se faceOk */
  face: Float32Array;
  faceOk: boolean;
  /** braccia come in BodyFrame.arms; valido se armsOk */
  arms: Float32Array;
  armsOk: boolean;
  /** quando (ms, performance.now) sono state viste le braccia */
  armsT: number;
}

export interface BodySource {
  readonly debug?: BodyDebug;
  start(): Promise<void>;
  stop(): void;
  /** Il prossimo frame nuovo (testa o braccia) o null: si chiama finché non torna null. Il frame è riusato. */
  poll(): BodyFrame | null;
  readonly stats: BodySourceStats;
}
