import { z } from 'zod';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

/** architecture.md § 13.3; the binding RL_AI_SUBMIT can count only per minute. */
export const SUBMITS_PER_HOUR = 20;

const Usage = z.tuple([
  z.object({
    sellerLastHour: z.number().int(),
    sellerRetryAfter: z.number().int().nullable(),
    today: z.number().int(),
    tomorrowAfter: z.number().int(),
  }),
]);

/** 429 once the seller's hour or everyone's day is spent; `app.ai_submit_usage` is migration 0005. */
export async function assertSubmitQuota(tx: Tx, sellerId: string, dailyCap: number): Promise<void> {
  const [usage] = Usage.parse(
    await tx.$queryRaw`
      select seller_last_hour as "sellerLastHour", seller_retry_after as "sellerRetryAfter",
             today, tomorrow_after as "tomorrowAfter"
      from app.ai_submit_usage(${sellerId}::uuid)`,
  );
  if (usage.sellerLastHour >= SUBMITS_PER_HOUR) {
    throw new ApiError(429, 'rate_limited', undefined, undefined, Math.max(1, usage.sellerRetryAfter ?? 1));
  }
  if (usage.today >= dailyCap) {
    throw new ApiError(429, 'ai_daily_cap', undefined, undefined, usage.tomorrowAfter);
  }
}
