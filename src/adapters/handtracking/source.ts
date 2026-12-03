// Contratto delle sorgenti di mani: camera reale (MediaPipe) o replay di una sessione registrata.
// La pipeline dei gesti non sa quale delle due sta usando: è così che testiamo senza webcam.
export type Handedness = 'Left' | 'Right';

export interface HandObservation {
  /** mano reale del giocatore (non quella vista allo specchio) */
  handedness: Handedness;
  score: number;
  /** 21 punti × (x, y, z) normalizzati all'immagine NON specchiata */
  image: Float32Array;
  /** 21 punti × (x, y, z) in metri, origine al centro della mano */
  world: Float32Array;
}

export interface HandFrame {
  /** ms, monotono */
  t: number;
  hands: HandObservation[];
}

export type HandSourceError = 'permission-denied' | 'no-camera' | 'camera-busy' | 'insecure-context' | 'model-failed' | 'unknown';

/** auto = la webcam decide (al buio rallenta); fixed = tempo di posa corto fissato dal gioco */
export type WebcamExposure = 'auto' | 'fixed';

export interface HandSourceStats {
  hz: number;
  inferenceMs: number;
  delegate: 'GPU' | 'CPU' | 'replay';
  /** immagini al secondo che la webcam consegna davvero (al buio molte webcam scendono a 7,5) */
  cameraHz?: number;
  /** luminosità media dell'immagine 0..1, prima della correzione */
  light?: number;
  /** guadagno di luminosità applicato prima del riconoscimento (1 = nessuno) */
  gain?: number;
  /** nome della webcam (chiave dei profili di calibrazione) */
  camera?: string;
  /** esposizione in uso: 'fixed' riuscita, 'auto', o 'unsupported' se la webcam non la permette */
  exposure?: WebcamExposure | 'unsupported';
  /** mani ritrovate con l'aiuto del corpo (totale) e costo medio di un tentativo (ms) */
  rescued?: number;
  rescueMs?: number;
  /** risoluzione reale del video */
  width?: number;
  height?: number;
}

export interface HandSource {
  readonly kind: 'camera' | 'replay';
  start(): Promise<void>;
  stop(): void;
  /** L'ultimo frame se è nuovo rispetto alla chiamata precedente, altrimenti null. */
  poll(): HandFrame | null;
  readonly video: HTMLVideoElement | null;
  readonly stats: HandSourceStats;
  /** Cambia l'esposizione della webcam (solo sorgenti camera). Ritorna false se non è supportata. */
  setExposure?(mode: WebcamExposure): Promise<boolean>;
}

export class HandSourceFailure extends Error {
  constructor(readonly code: HandSourceError, message: string) {
    super(message);
  }
}
