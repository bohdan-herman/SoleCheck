import type { ThemeColors } from '@solecheck/design/tokens';

type ScoreColor = keyof Pick<ThemeColors['ai'], 'scoreHigh' | 'scoreMid' | 'scoreLow'>;

/** The word and dot colour of an AI condition score 1–10 (design.md § 8.6); the word carries the meaning. */
export function conditionLevel(score: number): { word: string; color: ScoreColor } {
  if (score >= 9) return { word: 'Výborný', color: 'scoreHigh' };
  if (score >= 7) return { word: 'Velmi dobrý', color: 'scoreHigh' };
  if (score >= 5) return { word: 'Dobrý', color: 'scoreMid' };
  if (score >= 3) return { word: 'Opotřebený', color: 'scoreLow' };
  return { word: 'Silně opotřebený', color: 'scoreLow' };
}
