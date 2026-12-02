import { describe, expect, it } from 'vitest';
import { DEFAULT_CALIBRATION } from '../src/systems/gestures/features';
import { PROFILE_HISTORY, cameraKey, withCalibration, withObservations } from '../src/systems/gestures/profiles';
import { createSettingsStore, settingsSchema, defaultSettings } from '../src/game/settings';

describe('profili mani per webcam', () => {
  it('ogni webcam ha la sua calibrazione', () => {
    let p = withCalibration({}, 'Cam A', { ...DEFAULT_CALIBRATION, handSize: 0.1 }, false, '2026-12-01T10:00:00Z');
    p = withCalibration(p, 'Cam B', { ...DEFAULT_CALIBRATION, handSize: 0.2 }, true, '2026-12-01T11:00:00Z');
    expect(p['Cam A']!.calibration.handSize).toBe(0.1);
    expect(p['Cam B']!.calibration.handSize).toBe(0.2);
    expect(p['Cam B']!.labelsFlipped).toBe(true);
  });

  it('lo storico conserva le calibrazioni, fino a un massimo', () => {
    let p = {};
    for (let i = 0; i < PROFILE_HISTORY + 5; i++) p = withCalibration(p, 'Cam', { ...DEFAULT_CALIBRATION, handSize: i }, false, `t${i}`);
    const prof = withCalibration(p, 'Cam', DEFAULT_CALIBRATION, false, 'ultimo')['Cam']!;
    expect(prof.history).toHaveLength(PROFILE_HISTORY);
    expect(prof.history.at(-1)!.at).toBe('ultimo');
  });

  it('le osservazioni aggiornano solo profili esistenti', () => {
    expect(withObservations({}, 'Cam', { labelsFlipped: true }, 'x')).toEqual({});
    const p = withCalibration({}, 'Cam', DEFAULT_CALIBRATION, false, 'a');
    const q = withObservations(p, 'Cam', { labelsFlipped: true, cameraHz: 7.5, light: 0.12 }, 'b');
    expect(q['Cam']).toMatchObject({ labelsFlipped: true, cameraHz: 7.5, light: 0.12, updatedAt: 'b' });
    expect(q['Cam']!.history).toHaveLength(1);
  });

  it('chiave: nome della webcam o un default', () => {
    expect(cameraKey('  USB Camera ')).toBe('USB Camera');
    expect(cameraKey('')).toBe('webcam');
    expect(cameraKey(undefined)).toBe('webcam');
  });

  it('i profili passano lo schema delle impostazioni (e le vecchie impostazioni senza profili restano valide)', () => {
    const p = withCalibration({}, 'Cam', DEFAULT_CALIBRATION, false, 'a');
    expect(settingsSchema.safeParse({ ...defaultSettings, handProfiles: p }).success).toBe(true);
    expect(createSettingsStore().get().handProfiles).toEqual({});
  });
});
