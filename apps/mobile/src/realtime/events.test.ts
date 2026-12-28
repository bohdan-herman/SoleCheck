import { describe, expect, it } from '@jest/globals';
import { PAYMENT } from '../features/checkout/usePaymentStatus';
import { listingKey } from '../features/listing-detail/useListing';
import { ORDER, ORDERS } from '../features/orders/cache';
import { MY_LISTINGS } from '../features/sell/useSelling';
import { WALLET } from '../features/wallet/cache';
import { useOutbox } from '../state/outbox';
import { mine } from '../test/chat';
import { listingDetail } from '../test/listings';
import { createTestQueryClient } from '../test/render';
import { applyEvent } from './events';

describe('applyEvent', () => {
  it('has the listing and its check asked for again when the check moves', () => {
    const client = createTestQueryClient();
    const { id } = listingDetail();
    const other = listingKey('another', 'v');
    const keys = [listingKey(id, 'v'), ['ai-checks', id, 'v'], [MY_LISTINGS, 'v', ['checking']]];
    for (const key of [...keys, other]) client.setQueryData(key, {});
    applyEvent(client, 'v', {
      type: 'ai_check.updated',
      data: { listingId: id, aiCheckId: id, status: 'completed' },
    });
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  });

  it('has everything an order is in asked for again when it moves', () => {
    const client = createTestQueryClient();
    const keys = [
      [PAYMENT, 'v', 'a'],
      [ORDERS, 'v', 'buyer', ['new']],
      [ORDER, 'v', 'party', 'a'],
      [MY_LISTINGS, 'v', ['sold']],
      listingKey('a', 'v'),
    ];
    for (const key of keys) client.setQueryData(key, {});
    applyEvent(client, 'v', {
      type: 'order.updated',
      data: { orderId: listingDetail().id, status: 'new', paymentStatus: 'paid' },
    });
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('has the wallet asked for again when money moves in it', () => {
    const payoutId = listingDetail().id;
    for (const event of [
      { type: 'payout.updated', data: { payoutId, status: 'paid' } },
      { type: 'order.updated', data: { orderId: payoutId, status: 'delivered', paymentStatus: 'paid' } },
    ] as const) {
      const client = createTestQueryClient();
      client.setQueryData([WALLET, 'v', 'balance'], {});
      applyEvent(client, 'v', event);
      expect(client.getQueryState([WALLET, 'v', 'balance'])?.isInvalidated).toBe(true);
    }
  });

  it('settles a message whose answer got lost', () => {
    const sent = mine(1);
    const { clientMessageId, conversationId, senderId, createdAt } = sent;
    useOutbox.getState().put({
      clientMessageId,
      conversationId,
      senderId,
      createdAt,
      body: 'zpráva 1',
      photo: null,
      phase: 'failed',
    });
    applyEvent(createTestQueryClient(), 'v', { type: 'message.created', data: sent });
    expect(useOutbox.getState().messages).toEqual([]);
  });
});
