import { CheckoutConflict, type CheckoutInput, type CheckoutSession } from '@solecheck/contracts';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';
import { cancelPayment, createCheckout, verifyPayment } from '../../api/checkout';
import { ApiError } from '../../api/client';
import { readStripeKey } from '../../api/config';
import { errorNotice, type Notice } from '../../api/error-notice';
import { setPendingIntent } from '../../auth/pending-intent';
import { useSession } from '../../auth/session';
import { useCheckout, type PaymentResult, type Reservation } from '../../state/checkout';
import { CART_TAB } from '../cart/useAddToCart';
import { usePaymentSheet } from './usePaymentSheet';

const PROVIDER_DOWN: Notice = {
  text: 'Platební brána teď neodpovídá. Nic jsme vám nestrhli, zkuste to za chvíli.',
};
const NOT_FINISHED: Notice = { text: 'Platbu se nepodařilo dokončit. Zkuste to znovu.' };

type Phase = 'idle' | 'paying' | 'cancelling';
type Purchase = { listingIds: string[]; totalCzk: number };

/** The same decision has the same key, whatever has become of its first request. */
function attemptFor(input: CheckoutInput) {
  const { attempt, set } = useCheckout.getState();
  const request = JSON.stringify(input);
  if (attempt?.request === request) return attempt;
  const next = { key: Crypto.randomUUID(), request, startedAt: Date.now() };
  set({ attempt: next });
  return next;
}

/**
 * Until when the pairs are ours, by the clock of this phone, which may be
 * wrong: only the length comes from the server, counted from the moment we
 * asked, so the timer may end a little early and never late.
 */
function deadlineOf({ payment }: CheckoutSession, startedAt: number): number {
  return startedAt + (Date.parse(payment.expiresAt) - Date.parse(payment.createdAt));
}

function resultOf({ payment, orders }: CheckoutSession): PaymentResult {
  return {
    paymentId: payment.id,
    orders: orders.map(({ id, displayNumber, seller }) => ({ id, displayNumber, sellerName: seller.name })),
    listingIds: orders.flatMap(({ items }) => items.map(({ listingId }) => listingId)),
  };
}

/** Everything K4 can do with a payment, and where each of it leads (design.md § 4.6). */
export function usePayment() {
  const router = useRouter();
  const session = useSession();
  const openSheet = usePaymentSheet();
  const [phase, setPhase] = useState<Phase>('idle');
  const [notice, setNotice] = useState<Notice | null>(null);
  /** Two quick taps come before the first render. */
  const isBusy = useRef(false);

  const toCart = () => {
    router.dismissTo(CART_TAB);
  };
  const alertAndGo = (title: string, text?: string) => {
    Alert.alert(title, text, [{ text: 'Zpět do košíku', onPress: toCart }], { cancelable: false });
  };
  const showResult = (result: PaymentResult) => {
    useCheckout.getState().set({ result, reservation: null, attempt: null });
    router.replace({ pathname: '/checkout/result', params: { paymentId: result.paymentId } });
  };

  /** The pairs reserved for this payment; asked for once, then the same one is paid. */
  async function reserve({ listingIds, totalCzk }: Purchase): Promise<Reservation> {
    const { reservation, method, point, recipient, set } = useCheckout.getState();
    if (reservation) return reservation;
    if (!method || !point || !recipient) throw new Error('K4 opened without a delivery');
    const input = { listingIds, shipping: { method, ...point }, recipient, expectedTotalCzk: totalCzk };
    const { key, startedAt } = attemptFor(input);
    const checkout = await session.withToken((token) => createCheckout(token, key, input));
    const made = { checkout, deadline: deadlineOf(checkout, startedAt) };
    set({ reservation: made });
    return made;
  }

  function explainConflict(error: ApiError) {
    const conflict = CheckoutConflict.safeParse(error.details).data;
    // An earlier attempt of the same buyer is paid, or being processed: that is the news, not a lost pair.
    if (conflict?.paymentId !== undefined) {
      showResult({ paymentId: conflict.paymentId, orders: [], listingIds: [] });
    } else if (conflict?.listingIds.length === 0) alertAndGo('Cena se změnila');
    else alertAndGo('Některé páry už nejsou k dispozici');
  }

  function explain(error: unknown) {
    if (!(error instanceof ApiError)) {
      // No answer: the pairs may be reserved. The same key finds out.
      setNotice(errorNotice(error));
      return;
    }
    // This request has been answered; the next one is a new decision.
    useCheckout.getState().set({ attempt: null });
    if (error.code === 'listing_unavailable' || error.code === 'own_listing') explainConflict(error);
    else if (error.code === 'email_not_verified') {
      setPendingIntent({ reason: 'buy', href: CART_TAB });
      router.push('/verify-required');
    } else if (error.code === 'payment_provider_error') setNotice(PROVIDER_DOWN);
    else if (error.status !== 401) setNotice(errorNotice(error));
  }

  /** One thing at a time, from the first tap to the last answer. */
  async function exclusively(work: Exclude<Phase, 'idle'>, action: () => Promise<void>) {
    if (isBusy.current) return;
    isBusy.current = true;
    setPhase(work);
    setNotice(null);
    try {
      await action();
    } finally {
      isBusy.current = false;
      setPhase('idle');
    }
  }

  /**
   * The sheet may fail after the card has been charged, when the connection
   * breaks on the way back from the bank, and it fails again for a payment
   * that is already paid. So Stripe is asked before the buyer reads that
   * nothing has happened. No answer changes nothing: the next try asks again.
   */
  async function hasMovedOn(paymentId: string): Promise<boolean> {
    try {
      const { status } = await session.withToken((token) => verifyPayment(token, paymentId));
      return status !== 'requires_payment';
    } catch {
      return false;
    }
  }

  const pay = (purchase: Purchase) =>
    exclusively('paying', async () => {
      // Without a key the sheet could not open, and the pairs would be reserved for nothing.
      if (readStripeKey() === null) {
        setNotice(PROVIDER_DOWN);
        return;
      }
      let checkout: CheckoutSession;
      try {
        ({ checkout } = await reserve(purchase));
      } catch (error) {
        explain(error);
        return;
      }
      // A repeated request may find that the payment has ended in the meantime.
      const outcome =
        checkout.payment.status === 'requires_payment'
          ? // A native module that throws says as little about the money as one that has failed.
            await openSheet(checkout.stripe).catch(() => 'failed' as const)
          : 'paid';
      if (outcome === 'closed') return;
      if (outcome === 'paid' || (await hasMovedOn(checkout.payment.id))) showResult(resultOf(checkout));
      else setNotice(NOT_FINISHED);
    });

  /** True when the pairs are free again. When Stripe has the money after all, K5 takes over. */
  async function release({ checkout }: Reservation): Promise<boolean> {
    try {
      await session.withToken((token) => cancelPayment(token, checkout.payment.id));
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid_state') showResult(resultOf(checkout));
      else if (!(error instanceof ApiError && error.status === 401)) setNotice(errorNotice(error));
      return false;
    }
  }

  const cancel = () =>
    exclusively('cancelling', async () => {
      const { reservation, set } = useCheckout.getState();
      if (reservation && !(await release(reservation))) return;
      set({ reservation: null, attempt: null });
      toCart();
    });

  /** The time is up. The server ends such a payment by itself, so no answer is no obstacle. */
  const expire = () =>
    exclusively('cancelling', async () => {
      const { reservation, set } = useCheckout.getState();
      if (!reservation) return;
      await release(reservation);
      if (useCheckout.getState().result !== null) return;
      set({ reservation: null, attempt: null });
      alertAndGo('Rezervace vypršela', 'Zkontrolujte košík a zkuste to znovu.');
    });

  const leave = () => {
    if (isBusy.current) return;
    if (useCheckout.getState().reservation === null) {
      router.back();
      return;
    }
    Alert.alert('Zrušit platbu?', 'Rezervace párů se uvolní.', [
      { text: 'Zpět', style: 'cancel' },
      { text: 'Zrušit platbu', style: 'destructive', onPress: () => void cancel() },
    ]);
  };

  return { phase, notice, pay, cancel, expire, leave };
}
