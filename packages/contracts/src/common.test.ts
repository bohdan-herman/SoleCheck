import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ApiErrorBody, cursorPage, Limit, SizeEu } from './common.ts';
import { ERROR_MESSAGES_CS } from './error-messages.ts';

describe('ApiErrorBody', () => {
  it('accepts the api.yaml error envelope with details', () => {
    const body = {
      error: {
        code: 'listing_unavailable',
        message: 'Jeden z párů už není k dispozici.',
        requestId: 'r-1',
        details: { listingIds: ['0193f0a0-0000-7000-8000-00000000000a'], extra: 1 },
      },
    };
    expect(ApiErrorBody.parse(body)).toEqual(body);
  });

  it('rejects unknown codes and unknown fields', () => {
    expect(ApiErrorBody.safeParse({ error: { code: 'teapot', message: '', requestId: 'r' } }).success).toBe(
      false,
    );
    expect(
      ApiErrorBody.safeParse({ error: { code: 'not_found', message: '', requestId: 'r', stack: 'x' } })
        .success,
    ).toBe(false);
  });

  it('has a Czech default text for every code', () => {
    for (const text of Object.values(ERROR_MESSAGES_CS)) expect(text.length).toBeGreaterThan(0);
  });
});

describe('cursor pagination', () => {
  const Page = cursorPage(z.object({ id: z.string() }));

  it('parses a page and the last page', () => {
    expect(Page.parse({ items: [{ id: 'a' }], nextCursor: 'abc' }).nextCursor).toBe('abc');
    expect(Page.parse({ items: [], nextCursor: null }).nextCursor).toBeNull();
  });

  it('defaults and bounds the limit', () => {
    expect(Limit.parse(undefined)).toBe(20);
    expect(Limit.parse('50')).toBe(50);
    expect(Limit.safeParse('51').success).toBe(false);
  });
});

describe('SizeEu', () => {
  it('accepts half sizes within 16–52 only', () => {
    expect(SizeEu.parse(42.5)).toBe(42.5);
    expect(SizeEu.safeParse(42.3).success).toBe(false);
    expect(SizeEu.safeParse(15.5).success).toBe(false);
    expect(SizeEu.safeParse(52.5).success).toBe(false);
  });
});
