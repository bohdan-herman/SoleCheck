import { PublicUser } from '@solecheck/contracts';
import { z } from 'zod';
import type { Tx } from '../db/request-context.ts';

/**
 * Name and year of joining, the only things others learn about a user. RLS
 * hides other people's `users` rows; `app.public_profile` (migration 0004)
 * returns just these columns.
 */
export async function getPublicProfile(tx: Tx, userId: string): Promise<PublicUser> {
  const rows = await tx.$queryRaw`
    select id, name, member_since_year as "memberSinceYear" from app.public_profile(${userId}::uuid)`;
  return z.tuple([PublicUser]).parse(rows)[0];
}
