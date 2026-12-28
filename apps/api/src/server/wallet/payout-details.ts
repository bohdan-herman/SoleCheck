import type { BankAccountInput, PayoutDetails } from '@solecheck/contracts';
import { ibanLast4, normalizeIban } from '@solecheck/domain';
import type { z } from 'zod';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import type { IbanVault } from './crypto.ts';

/** Where a person wants their money. The whole number is in the clear only here and in the vault. */
export type BankAccount = { iban: string; accountHolder: string };

/** An IBAN with valid checksums, or 422 `invalid_iban`; the refusal never repeats it. */
export function readBankAccount({ iban, accountHolder }: z.output<typeof BankAccountInput>): BankAccount {
  const normalized = normalizeIban(iban);
  if (normalized === null) throw new ApiError(422, 'invalid_iban');
  return { iban: normalized, accountHolder };
}

export type SealedDetails = { ibanEncrypted: string; ibanLast4: string; accountHolder: string };

/** The row of `payout_details` for this person, ready before a transaction begins. */
export async function sealDetails(
  vault: IbanVault,
  userId: string,
  { iban, accountHolder }: BankAccount,
): Promise<SealedDetails> {
  return { ibanEncrypted: await vault.seal(iban, { userId }), ibanLast4: ibanLast4(iban), accountHolder };
}

/** Saves the account for next time, over the one that was there. */
export async function saveDetails(tx: Tx, userId: string, details: SealedDetails): Promise<PayoutDetails> {
  const { ibanLast4, accountHolder, updatedAt } = await tx.payoutDetails.upsert({
    where: { userId },
    create: { userId, ...details },
    update: details,
  });
  return { ibanLast4, accountHolder, updatedAt: updatedAt.toISOString() };
}

/** `GET /wallet/payout-details`; 404 until something has been saved. */
export async function getDetails(tx: Tx, userId: string): Promise<PayoutDetails> {
  const details = await tx.payoutDetails.findUnique({
    where: { userId },
    select: { ibanLast4: true, accountHolder: true, updatedAt: true },
  });
  if (!details) throw new ApiError(404, 'not_found');
  return { ...details, updatedAt: details.updatedAt.toISOString() };
}
