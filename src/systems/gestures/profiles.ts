// Profili mani per webcam: ogni webcam ha la sua calibrazione, le sue etichette destra/sinistra e uno
// storico delle calibrazioni. Funzioni pure (niente localStorage qui): le salva l'App nelle impostazioni.
import type { HandProfile } from '../../game/settings';
import type { Calibration } from './features';

/** calibrazioni tenute nello storico di ogni webcam */
export const PROFILE_HISTORY = 20;

export type HandProfiles = Record<string, HandProfile>;

/** Chiave del profilo: il nome della webcam (stabile tra le sessioni, a differenza del deviceId). */
export function cameraKey(label: string | undefined): string {
  const k = (label ?? '').trim();
  return k || 'webcam';
}

const copyCal = (c: Calibration): Calibration => ({ handSize: c.handSize, boxMin: [c.boxMin[0], c.boxMin[1]], boxMax: [c.boxMax[0], c.boxMax[1]], pinchClose: c.pinchClose });

/** Nuovi profili con la calibrazione aggiunta (in uso e in fondo allo storico, che resta corto). */
export function withCalibration(profiles: HandProfiles, camera: string, cal: Calibration, labelsFlipped: boolean, at: string): HandProfiles {
  const old = profiles[camera];
  const history = [...(old?.history ?? []), { ...copyCal(cal), at }].slice(-PROFILE_HISTORY);
  return { ...profiles, [camera]: { ...old, calibration: copyCal(cal), labelsFlipped, history, updatedAt: at } };
}

/** Nuovi profili con le osservazioni della sessione (etichette invertite, fps della webcam, luce). */
export function withObservations(
  profiles: HandProfiles,
  camera: string,
  obs: { labelsFlipped: boolean; cameraHz?: number; light?: number },
  at: string,
): HandProfiles {
  const old = profiles[camera];
  if (!old) return profiles;
  return { ...profiles, [camera]: { ...old, labelsFlipped: obs.labelsFlipped, cameraHz: obs.cameraHz ?? old.cameraHz, light: obs.light ?? old.light, updatedAt: at } };
}
