import type { AiReviewReason, AiVerdict } from '@solecheck/contracts';

/** design.md § 11.3: words only for administrators, never shown to a seller or a buyer. */
export const REASON_LABELS: Readonly<Record<AiReviewReason, string>> = {
  low_authenticity: 'Nízký odhad pravosti',
  suspicious: 'AI: sporné',
  fake: 'AI: padělek?',
  sku_mismatch: 'SKU nesouhlasí',
  unusable_photo: 'Nepoužitelná fotka',
  ai_failed: 'AI kontrola selhala',
};

export const VERDICT_LABELS: Readonly<Record<AiVerdict, string>> = {
  ok: 'AI: v pořádku',
  suspicious: 'AI: sporné',
  fake: 'AI: padělek?',
};

export const VERDICT_TONES = { ok: 'neutral', suspicious: 'warning', fake: 'danger' } as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** «čeká 3 h»: how long a check has been waiting. */
export function waitingFor(since: string, now: Date): string {
  const ms = Math.max(0, now.getTime() - Date.parse(since));
  if (ms < HOUR) return `čeká ${Math.floor(ms / MINUTE)} min`;
  if (ms < 2 * DAY) return `čeká ${Math.floor(ms / HOUR)} h`;
  return `čeká ${Math.floor(ms / DAY)} d`;
}

/** Two decimals, as stored: the threshold is decided on them. */
export function exactPercent(pct: number): string {
  return pct.toFixed(2).replace('.', ',');
}
