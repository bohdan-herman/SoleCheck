import { PHOTO_ANGLES } from './state-machines.ts';

/**
 * What happens to a model's answer before anybody relies on it
 * (architecture.md § 9.4). The answer, and any writing in the photos behind
 * it, is untrusted: these rules read only its fields, and whatever is unclear
 * goes to a person.
 */

export const DEFECT_CODES = [
  'sole_separation',
  'midsole_dirt',
  'toe_crease',
  'heel_wear',
  'outsole_wear',
  'upper_stain',
  'upper_tear',
  'yellowing',
  'missing_laces',
  'box_damage',
  'other',
] as const;
export type DefectCode = (typeof DEFECT_CODES)[number];

/** Sellers and buyers read these, never the model's own words for a defect. */
export const DEFECT_LABELS_CS: Readonly<Record<DefectCode, string>> = {
  sole_separation: 'Odlepená podrážka',
  midsole_dirt: 'Znečištěná mezipodešev',
  toe_crease: 'Pomačkaná špička',
  heel_wear: 'Opotřebená pata',
  outsole_wear: 'Sešlapaná podrážka',
  upper_stain: 'Skvrna na svršku',
  upper_tear: 'Natržený svršek',
  yellowing: 'Zažloutnutí',
  missing_laces: 'Chybějící tkaničky',
  box_damage: 'Poškozená krabice',
  other: 'Jiná vada',
};

/** Stems, matched without case and diacritics. */
const ACCUSING_STEMS = ['podvod', 'padel', 'fales', 'fake', 'replik', 'napodob', 'counterfeit', 'scam'];
/** Common in any English sentence and no Czech words. */
const ENGLISH_WORDS = /\b(?:the|and|is|with|of)\b/;

/** Lower case, no diacritics, no invisible characters that could split a word. */
function plainLetters(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .toLowerCase();
}

/** May a text by the model be shown to users? Anything doubtful is not. */
export function isNeutralCzech(text: string): boolean {
  const plain = plainLetters(text);
  // Czech has Latin letters only; look-alikes from other scripts would also hide a stem.
  if (/(?!\p{Script=Latin})\p{L}/u.test(plain)) return false;
  return !ENGLISH_WORDS.test(plain) && !ACCUSING_STEMS.some((stem) => plain.includes(stem));
}

/** The text for users, or null when there is none to show. */
export function publicAiText(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? '';
  return trimmed !== '' && isNeutralCzech(trimmed) ? trimmed : null;
}

/** What the model read on the label; models also answer "" for «not legible». */
export function normalizeLabelSku(read: string | null): string | null {
  const trimmed = read?.trim() ?? '';
  return comparableSku(trimmed) === '' ? null : trimmed;
}

/** Labels print the same SKU with a dash, a space or a slash. */
function comparableSku(sku: string): string {
  return sku.replace(/[\s\p{Pd}\p{Cf}/]/gu, '').toUpperCase();
}

/** Whether the label says another SKU than the catalogue; an unreadable label says nothing. */
export function isOtherSku(labelSku: string | null, sku: string): boolean {
  const read = normalizeLabelSku(labelSku);
  return read !== null && comparableSku(read) !== comparableSku(sku);
}

export type AiVerdictCode = 'ok' | 'suspicious' | 'fake';
export type AiReviewReasonCode =
  'fake' | 'sku_mismatch' | 'suspicious' | 'unusable_photo' | 'low_authenticity' | 'ai_failed';

export type AiAnswer = {
  authenticityPct: number;
  verdict: AiVerdictCode;
  labelSkuRead: string | null;
  angles: readonly { angle: string; status: 'ok' | 'warn' | 'unusable' }[];
};

export type AiDecision = { verdict: AiVerdictCode; reviewReason: AiReviewReasonCode | null };

/** Every photo judged exactly once: an answer that skipped one says nothing about it. */
function allPhotosUsable(angles: AiAnswer['angles']): boolean {
  return (
    angles.length === PHOTO_ANGLES.length &&
    PHOTO_ANGLES.every((name) => angles.some(({ angle, status }) => angle === name && status !== 'unusable'))
  );
}

/**
 * Publish, or let a person decide? With several reasons the administrator
 * sees the most serious one. The AI itself never rejects a listing.
 */
export function decideAiCheck(
  answer: AiAnswer,
  { sku, thresholdPct }: { sku: string; thresholdPct: number },
): AiDecision {
  const { authenticityPct, verdict } = answer;
  if (verdict === 'fake') return { verdict, reviewReason: 'fake' };
  if (isOtherSku(answer.labelSkuRead, sku)) {
    return { verdict: 'suspicious', reviewReason: 'sku_mismatch' };
  }
  if (verdict === 'suspicious') return { verdict, reviewReason: 'suspicious' };
  if (!allPhotosUsable(answer.angles)) return { verdict, reviewReason: 'unusable_photo' };
  // Written so that NaN goes to review as well.
  if (!(authenticityPct >= thresholdPct)) return { verdict, reviewReason: 'low_authenticity' };
  return { verdict, reviewReason: null };
}

/** Two decimals as stored, rounded down: 89.996 must not read as 90 next to a threshold of 90. */
export function storedAuthenticityPct(pct: number): number {
  const hundredths = Math.round(pct * 100);
  return (hundredths / 100 > pct ? hundredths - 1 : hundredths) / 100;
}
