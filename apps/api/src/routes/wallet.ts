import { BankAccountInput, RequestPayoutInput, WalletPageQuery } from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { withRequestContext, type Tx } from '../server/db/request-context.ts';
import { parseJsonBody, parseQuery } from '../server/http/validate.ts';
import { idempotencyKey } from '../server/security/idempotency.ts';
import { apiRateLimit } from '../server/security/rate-limit.ts';
import { getDetails, readBankAccount, saveDetails, sealDetails } from '../server/wallet/payout-details.ts';
import { listOwnPayouts, requestPayout } from '../server/wallet/payouts.ts';
import { getWallet, listMovements } from '../server/wallet/read.ts';

/** One transaction of the caller, who is the only owner of a wallet these routes know. */
function asOwner<T>(c: Context<AppEnv>, fn: (tx: Tx, userId: string) => Promise<T>): Promise<T> {
  const auth = authOf(c);
  return withRequestContext(c.get('services').prisma, actorOf(auth), (tx) => fn(tx, auth.userId));
}

/** `/api/v1/wallet` (api.yaml tag `wallet`). */
export const walletRoutes = new Hono<AppEnv>()
  .use(requireAuth, apiRateLimit, requirePolicy('wallet.use'))
  .get('/', async (c) =>
    c.json(await asOwner(c, (tx, userId) => getWallet(tx, userId, c.get('config').PAYOUT_MIN_CZK))),
  )
  .get('/transactions', async (c) => {
    const query = parseQuery(c, WalletPageQuery);
    return c.json(await asOwner(c, (tx, userId) => listMovements(tx, userId, query)));
  })
  .get('/payout-details', async (c) => c.json(await asOwner(c, getDetails)))
  .put('/payout-details', async (c) => {
    const account = readBankAccount(await parseJsonBody(c, BankAccountInput));
    const details = await sealDetails(c.get('services').ibanVault, authOf(c).userId, account);
    return c.json(await asOwner(c, (tx, userId) => saveDetails(tx, userId, details)));
  })
  .get('/payouts', async (c) => {
    const query = parseQuery(c, WalletPageQuery);
    return c.json(await asOwner(c, (tx, userId) => listOwnPayouts(tx, userId, query)));
  })
  .post('/payouts', async (c) => {
    const request = { userId: authOf(c).userId, key: idempotencyKey(c) };
    const input = await parseJsonBody(c, RequestPayoutInput);
    return c.json(await requestPayout(c.get('services').payouts(c.get('config')), request, input), 201);
  });
