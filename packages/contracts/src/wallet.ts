import { z } from 'zod';
import { Cursor, cursorPage, Limit, PayoutStatus, Uuid } from './common.ts';
import { freeText } from './query.ts';

const Czk = z.number().int();
const Moment = z.iso.datetime();

/** `GET /wallet`; all zeros before the first sale. */
export const Wallet = z.object({
  /** Paid, waiting for the delivery. */
  pendingCzk: Czk,
  /** Can be paid out. */
  availableCzk: Czk,
  /** In the open payout request. */
  payoutReservedCzk: Czk,
  payoutMinCzk: Czk,
  hasPayoutDetails: z.boolean(),
});
export type Wallet = z.infer<typeof Wallet>;

export const WalletTransactionKind = z.enum([
  'sale_paid',
  'sale_released',
  'sale_refunded',
  'payout_requested',
  'payout_rejected',
  'payout_paid',
  'adjustment',
]);
export type WalletTransactionKind = z.infer<typeof WalletTransactionKind>;

/** One movement in the wallet, from the side of the account a person looks at. */
export const WalletTransaction = z.object({
  id: Uuid,
  kind: WalletTransactionKind,
  /** «Prodej · Nike Dunk Low». */
  title: z.string().optional(),
  payoutStatus: PayoutStatus.nullable().optional(),
  account: z.enum(['pending', 'available', 'payout_reserved']),
  /** With its sign. */
  amountCzk: Czk,
  orderId: Uuid.nullable().optional(),
  payoutId: Uuid.nullable().optional(),
  memo: z.string().nullable().optional(),
  createdAt: Moment,
});
export type WalletTransaction = z.infer<typeof WalletTransaction>;

export const WalletTransactionsPage = cursorPage(WalletTransaction);
export type WalletTransactionsPage = z.infer<typeof WalletTransactionsPage>;

/** `GET /wallet/transactions` and `GET /wallet/payouts`, parsed from the URL. */
export const WalletPageQuery = z.object({ cursor: Cursor.optional(), limit: Limit });
export type WalletPageQuery = z.output<typeof WalletPageQuery>;

export const IBAN_INPUT_MIN = 15;
export const IBAN_INPUT_MAX = 42;
export const ACCOUNT_HOLDER_MIN = 2;
export const ACCOUNT_HOLDER_MAX = 100;

/** Where the money goes. Whether the IBAN is a real one decides `normalizeIban`: that is a 422, not a 400. */
export const BankAccountInput = z.strictObject({
  iban: z.string().min(IBAN_INPUT_MIN).max(IBAN_INPUT_MAX),
  accountHolder: freeText(ACCOUNT_HOLDER_MAX).pipe(z.string().min(ACCOUNT_HOLDER_MIN)),
});
export type BankAccountInput = z.input<typeof BankAccountInput>;

/** The least and the rest of the wallet are for the server to say: 422 `below_minimum`, `insufficient_funds`. */
export const RequestPayoutInput = z.strictObject({
  amountCzk: z.number().int().positive(),
  /** Without it the saved account is used. */
  bankAccount: BankAccountInput.optional(),
  /** «Zapamatovat účet»; only together with `bankAccount`. */
  saveBankAccount: z.boolean().default(false),
});
export type RequestPayoutInput = z.input<typeof RequestPayoutInput>;

export const IbanLast4 = z.string().regex(/^[0-9A-Z]{4}$/);

/** `GET /wallet/payout-details`: never the whole IBAN. */
export const PayoutDetails = z.object({
  ibanLast4: IbanLast4,
  accountHolder: z.string(),
  updatedAt: Moment,
});
export type PayoutDetails = z.infer<typeof PayoutDetails>;

/** A payout request as its owner sees it. */
export const Payout = z.object({
  id: Uuid,
  amountCzk: Czk,
  status: PayoutStatus,
  ibanLast4: IbanLast4,
  bankReference: z.string().nullable().optional(),
  rejectReason: z.string().nullable().optional(),
  createdAt: Moment,
  decidedAt: Moment.nullable().optional(),
  paidAt: Moment.nullable().optional(),
});
export type Payout = z.infer<typeof Payout>;

export const PayoutsPage = cursorPage(Payout);
export type PayoutsPage = z.infer<typeof PayoutsPage>;
