// Allenamento "Arti del combattimento": ogni prova e ogni voce da fare hanno i testi completi, con
// istruzioni separate per mouse e tastiera e per la webcam, in italiano e in inglese.
import { afterEach, describe, expect, it } from 'vitest';
import { ARTS_LESSONS, COURSES, checklistItems, isCourseId } from '../src/gameplay/modes/training/lessons';
import { setLanguage, t, type I18nKey } from '../src/systems/ui/i18n';

const weapons = import.meta.glob('../content/weapons/*.ts', { eager: true, import: 'default' }) as Record<string, { id: string }>;
/** una chiave tradotta: t() ritorna la chiave stessa se manca */
const has = (k: string) => t(k as I18nKey) !== k && t(k as I18nKey).length > 0;

afterEach(() => setLanguage('it'));

describe('allenamento: arti del combattimento', () => {
  it('è un percorso del menu', () => {
    expect(isCourseId('arts')).toBe(true);
    expect(COURSES.arts).toBe(ARTS_LESSONS);
    expect(ARTS_LESSONS.length).toBeGreaterThanOrEqual(6);
  });

  it.each(['it', 'en'] as const)('testi completi (%s): prove, voci, istruzioni per tastiera e webcam', (lang) => {
    setLanguage(lang);
    const missing: string[] = [];
    for (const k of ['course.arts', 'course.arts.desc', 'train.complete.arts']) if (!has(k)) missing.push(k);
    for (const l of ARTS_LESSONS) {
      for (const k of [l.title, l.goalText, l.tip, l.help, ...(l.control ? [l.control] : [])]) if (!has(k)) missing.push(k);
      expect(l.goal.type).toBe('checklist');
      for (const id of checklistItems(l)) {
        for (const suffix of ['', '.kbm', '.hands']) {
          const k = `train.ar.item.${id}${suffix}`;
          if (!has(k)) missing.push(k);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('le istruzioni per tastiera e per webcam sono diverse dove i comandi sono diversi', () => {
    const differ = ['strike', 'dash', 'chant', 'minimal-circle', 'domain'];
    for (const id of differ) expect(t(`train.ar.item.${id}.kbm` as I18nKey)).not.toBe(t(`train.ar.item.${id}.hands` as I18nKey));
  });

  it('le armi della prova esistono', () => {
    const ids = new Set(Object.values(weapons).map((w) => w.id));
    for (const l of ARTS_LESSONS) {
      for (const id of checklistItems(l)) if (id.startsWith('weapon-')) expect(ids.has(id.slice('weapon-'.length))).toBe(true);
    }
  });

  it('solo la prova del Santuario parte con la Risonanza piena', () => {
    expect(ARTS_LESSONS.filter((l) => l.resonance).map((l) => l.id)).toEqual(['ar-domain']);
  });
});
