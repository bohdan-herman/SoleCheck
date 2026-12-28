/** «12. 3. 2026». */
export function formatDate(date: Date): string {
  return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()}`;
}

/** «12. 3.» this year, «12. 3. 2025» otherwise (design.md § 11.1), in the device's time zone. */
export function formatDay(date: Date, now: Date): string {
  const day = `${date.getDate()}. ${date.getMonth() + 1}.`;
  return date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`;
}

/** The day and month in the genitive, as in «12. března». */
const MONTHS = [
  'ledna',
  'února',
  'března',
  'dubna',
  'května',
  'června',
  'července',
  'srpna',
  'září',
  'října',
  'listopadu',
  'prosince',
] as const;

/** Whole calendar days from `date` to `now`; a summer-time change does not move the midnight. */
function daysAgo(date: Date, now: Date): number {
  const midnight = (at: Date) => Date.UTC(at.getFullYear(), at.getMonth(), at.getDate());
  return Math.round((midnight(now) - midnight(date)) / 86_400_000);
}

/** «14:07», «9:05». */
export function formatTime(date: Date): string {
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/** How long ago, for a list: «14:07» today, then «včera», then «12. 3.» (design.md M1). */
export function formatRecent(date: Date, now: Date): string {
  const days = daysAgo(date, now);
  if (days <= 0) return formatTime(date);
  return days === 1 ? 'včera' : formatDay(date, now);
}

/** After a verb, as in «zaplaceno před 2 dny» (design.md U5): «dnes», «včera», «před 2 dny». */
export function formatDaysAgo(date: Date, now: Date): string {
  const days = daysAgo(date, now);
  if (days <= 0) return 'dnes';
  return days === 1 ? 'včera' : `před ${days} dny`;
}

/** A heading above a day of messages: «Dnes», «Včera», «12. března», «12. března 2025». */
export function formatDayHeading(date: Date, now: Date): string {
  const days = daysAgo(date, now);
  if (days <= 0) return 'Dnes';
  if (days === 1) return 'Včera';
  const day = `${date.getDate()}. ${MONTHS[date.getMonth()] ?? ''}`;
  return date.getFullYear() === now.getFullYear() ? day : `${day} ${date.getFullYear()}`;
}

/** «2021-03-10» of the calendar day on the device; a day has no time zone. */
export function toDay(date: Date): string {
  const pad = (part: number, length: number) => String(part).padStart(length, '0');
  return [pad(date.getFullYear(), 4), pad(date.getMonth() + 1, 2), pad(date.getDate(), 2)].join('-');
}

/** The other way round: the beginning of that day on the device. */
export function parseDay(day: string): Date {
  return new Date(`${day}T00:00:00`);
}
