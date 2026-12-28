import type { RequestPayoutInput } from '@solecheck/contracts';
import { salePaidLines, saleReleasedLines } from '@solecheck/domain';
import { env } from 'cloudflare:workers';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { vi } from 'vitest';
import { app } from '../app.ts';
import type { AppPrismaClient } from '../server/db/client.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { postAll } from '../server/wallet/post.ts';
import { BASE_URL } from './api.ts';
import { randomIp } from './auth.ts';
import { decide } from './orders.ts';
import type { Person } from './sellers.ts';

/** Published examples (IBAN Registry, ČNB); nobody's real accounts. */
export const IBAN = 'CZ6508000000192000145399';
export const OTHER_IBAN = 'CZ9455000000001011038930';
export const BANK_ACCOUNT = { iban: 'CZ65 0800 0000 1920 0014 5399', accountHolder: 'Jana Testovací' };
export const OTHER_ACCOUNT = { iban: OTHER_IBAN, accountHolder: 'Jana Nová' };

/** Money of a sale without the sale: delivered, or still waiting. */
export function earn(
  prisma: AppPrismaClient,
  sellerId: string,
  { available = 0, pending = 0 }: { available?: number; pending?: number },
): Promise<string[]> {
  const sale = (totalCzk: number) => ({ sellerId, totalCzk, feeCzk: 0 });
  const id = crypto.randomUUID();
  return withSystemContext(prisma, (tx) =>
    postAll(tx, [
      {
        kind: 'sale_paid',
        idempotencyKey: `test:${id}:paid`,
        lines: salePaidLines(sale(available + pending)),
      },
      ...(available === 0
        ? []
        : [
            {
              kind: 'sale_released' as const,
              idempotencyKey: `test:${id}:released`,
              lines: saleReleasedLines(sale(available)),
            },
          ]),
    ]),
  );
}

/** A request for a payout as the app sends it; a new key unless given. */
export const askForPayout = (
  { token }: Person,
  body: RequestPayoutInput | Record<string, unknown>,
  key: string | null = crypto.randomUUID(),
): Promise<Response> => decide('/wallet/payouts', token, { key, body });

/** All of a person's accounts that have ever had anything on them. */
export async function balancesOf(prisma: AppPrismaClient, { id }: Person): Promise<Record<string, number>> {
  const accounts = await withSystemContext(prisma, (tx) =>
    tx.ledgerAccount.findMany({ where: { ownerId: id }, orderBy: { kind: 'asc' } }),
  );
  return Object.fromEntries(accounts.map(({ kind, balanceCzk }) => [kind, Number(balanceCzk)]));
}

/** What a payout has written to the ledger: `kind account amount`, in alphabetical order. */
export async function payoutLedger(prisma: AppPrismaClient, payoutRequestId: string): Promise<string[]> {
  const entries = await withSystemContext(prisma, (tx) =>
    tx.ledgerEntry.findMany({
      where: { transaction: { payoutRequestId } },
      include: { transaction: true, account: true },
    }),
  );
  return entries
    .map(({ transaction, account, amountCzk }) => `${transaction.kind} ${account.kind} ${amountCzk}`)
    .sort();
}

/** Everything the Worker says to its logs from now on. */
export function catchLogs(): string[] {
  const lines: string[] = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void lines.push(args.map(String).join(' ')));
  }
  return lines;
}

/** The Worker as it is with other bindings, e.g. without a secret. */
export async function callWith(
  bindings: Partial<Record<keyof Env, unknown>>,
  path: string,
  { token, method = 'GET', key, body }: { token: string; method?: string; key?: string; body?: unknown },
): Promise<Response> {
  const ctx = createExecutionContext();
  const request = new Request(`${BASE_URL}/api/v1${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'cf-connecting-ip': randomIp(),
      'content-type': 'application/json',
      ...(key === undefined ? {} : { 'idempotency-key': key }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const res = await app.fetch(request, { ...env, ...bindings }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
