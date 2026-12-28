import { describe, expect, it } from 'vitest';
import {
  formatDate,
  parseDay,
  toDay,
  formatDay,
  formatDayHeading,
  formatDaysAgo,
  formatRecent,
  formatTime,
} from './date-format.ts';

describe('formatDay', () => {
  it('leaves out the current year', () => {
    const now = new Date(2026, 11, 22);
    expect(formatDay(new Date(2026, 2, 12), now)).toBe('12. 3.');
    expect(formatDay(new Date(2025, 11, 31), now)).toBe('31. 12. 2025');
    expect(formatDate(new Date(2026, 2, 12))).toBe('12. 3. 2026');
  });
});

describe('times of messages', () => {
  const now = new Date(2026, 2, 30, 0, 10);

  it('writes the time without a leading zero in the hour', () => {
    expect(formatTime(new Date(2026, 2, 30, 9, 5))).toBe('9:05');
    expect(formatTime(new Date(2026, 2, 30, 14, 7))).toBe('14:07');
  });

  it('goes by calendar days, also over the change to summer time', () => {
    expect(formatRecent(new Date(2026, 2, 30, 0, 5), now)).toBe('0:05');
    expect(formatRecent(new Date(2026, 2, 29, 23, 59), now)).toBe('včera');
    expect(formatRecent(new Date(2026, 2, 28, 23, 59), now)).toBe('28. 3.');
    expect(formatRecent(new Date(2025, 11, 31), now)).toBe('31. 12. 2025');
  });

  it('says how long ago something was paid', () => {
    expect(formatDaysAgo(new Date(2026, 2, 30, 0, 5), now)).toBe('dnes');
    expect(formatDaysAgo(new Date(2026, 2, 29, 23, 59), now)).toBe('včera');
    expect(formatDaysAgo(new Date(2026, 2, 28), now)).toBe('před 2 dny');
    expect(formatDaysAgo(new Date(2026, 2, 1), now)).toBe('před 29 dny');
  });

  it('names the days of a conversation', () => {
    expect(formatDayHeading(now, now)).toBe('Dnes');
    expect(formatDayHeading(new Date(2026, 2, 29), now)).toBe('Včera');
    expect(formatDayHeading(new Date(2026, 2, 12), now)).toBe('12. března');
    expect(formatDayHeading(new Date(2025, 8, 1), now)).toBe('1. září 2025');
  });

  it('takes a clock slightly behind the server for today', () => {
    expect(formatDayHeading(new Date(2026, 2, 31, 0, 1), now)).toBe('Dnes');
  });
});

describe('a day without a time', () => {
  it('stays the same day there and back', () => {
    for (const day of ['2021-03-10', '2024-02-29', '2026-03-29', '0987-01-01']) {
      expect(toDay(parseDay(day))).toBe(day);
    }
    expect(toDay(new Date(2021, 2, 10, 23, 59))).toBe('2021-03-10');
  });
});
