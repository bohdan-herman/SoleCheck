import type { AiReviewReason, AiVerdict, ReportReason, ReportStatus } from '@solecheck/contracts';
import { formatDay, formatTime } from '@solecheck/domain';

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

export const REPORT_REASON_LABELS: Readonly<Record<ReportReason, string>> = {
  spam: 'Spam',
  abuse: 'Urážky',
  scam: 'Podvod',
  other: 'Jiné',
};

export const REPORT_STATUS_LABELS: Readonly<Record<ReportStatus, string>> = {
  open: 'Otevřené',
  resolved: 'Vyřešeno',
  message_hidden: 'Zpráva skryta',
};

/** «nahlášeno 12. 3. 14:20». */
export function reportedAt(createdAt: string, now: Date): string {
  const date = new Date(createdAt);
  return `nahlášeno ${formatDay(date, now)} ${formatTime(date)}`;
}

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
