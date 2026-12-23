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

/** `DD1391-100`, `HQ8708`, `B75806`: letters first, so no phone number. */
const SKU = /(?<![\p{L}\p{Nd}])(?:[a-z]{2}\d{4}(?:[-/]\d{3})?|[a-z]\d{5})(?!\p{Nd})/gu;
/** `42.5`, `42,5`: a label lists several, which together have as many digits as a phone. */
const HALF_SIZE = /(?<![\p{Nd}.,])\p{Nd}{1,2}[.,]5(?![.,]?\p{Nd})/gu;
/** Nine digits, however they are spaced; with a leading «+» seven are enough. */
const PHONE = /\p{Nd}(?:[\s.\p{Pd}/()_*•·]{0,3}\p{Nd}){8,}|\+\s*\p{Nd}(?:[\s.\p{Pd}/()_*•·]{0,3}\p{Nd}){6,}/u;
/** A dot straight between a word and letters; «vel.EU 43» is a size. */
const DOMAIN = /[\p{L}\p{Nd}-]\.(?!(?:eu|us|uk)\s*\p{Nd})\p{L}{2,}(?![\p{L}\p{Nd}])/u;
/** The same pulled apart: only endings no Czech sentence begins with. */
const SPACED_DOMAIN =
  /[\p{L}\p{Nd}][\s()[\]]*\.[\s()[\]]*(?:cz|sk|com|net|org|shop|eu(?!\s*\p{Nd}))(?![\p{L}\p{Nd}])/u;

/**
 * An address, a link or a phone number. It can only come from writing in a
 * photo, and publishing it would be an advertisement in our name.
 */
export function hasContact(text: string): boolean {
  const plain = plainLetters(text).replaceAll('\u3002', '.');
  return (
    plain.includes('@') ||
    plain.includes('://') ||
    DOMAIN.test(plain) ||
    SPACED_DOMAIN.test(plain) ||
    PHONE.test(plain.replace(SKU, ' ').replace(HALF_SIZE, ','))
  );
}

/** The text for users, or null when there is none to show. */
export function publicAiText(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? '';
  return trimmed !== '' && isNeutralCzech(trimmed) && !hasContact(trimmed) ? trimmed : null;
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
