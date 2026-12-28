import type { Order } from '@solecheck/contracts';
import { formatDay } from '@solecheck/domain';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Alert } from 'react-native';
import type { OrderSide } from '../../api/orders';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { OrderFrame } from './OrderFrame';
import { useOrder, useOrderActions } from './useOrders';

function Note({ children }: { children: string }) {
  return (
    <Text variant="footnote" tone="secondary" align="center">
      {children}
    </Text>
  );
}

/** Ends a sentence: «27. 3.» has its full stop already, «3. 1. 2027.» needs one. */
function dayAtEnd(at: string): string {
  const day = formatDay(new Date(at), new Date());
  return day.endsWith('.') ? day : `${day}.`;
}

/** The buyer can always write; the seller only answers, so there has to be a conversation already. */
function ChatButton({ order: { items, myRole } }: { order: Order }) {
  const router = useRouter();
  const conversationId = items.find((item) => item.conversationId !== null)?.conversationId;
  const listingId = items[0]?.listingId;
  if (!conversationId && (myRole === 'seller' || listingId === undefined)) return null;
  return (
    <Button
      testID="order-chat"
      variant="secondary"
      label={myRole === 'buyer' ? 'Napsat prodejci' : 'Napsat kupujícímu'}
      onPress={() => {
        if (conversationId) {
          router.push({ pathname: '/chat/[conversationId]', params: { conversationId } });
        } else if (listingId !== undefined) {
          router.push({ pathname: '/chat/new', params: { listingId } });
        }
      }}
    />
  );
}

function BuyerActions({ order }: { order: Order }) {
  const online = useOnline();
  const { busy, confirm } = useOrderActions(order.id);
  const toast = useToast();
  const isOnTheWay = order.status === 'shipped';
  const send = async () => {
    const result = await confirm();
    if (result?.outcome === 'done') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else if (result) toast(result.text);
  };
  const ask = () => {
    Alert.alert('Potvrdit převzetí?', 'Potvrďte, až budete mít boty v ruce. Prodejci se tím uvolní peníze.', [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Potvrdit převzetí', onPress: () => void send() },
    ]);
  };
  return (
    <BottomBar
      testID="buyer-actions"
      secondary={<ChatButton order={order} />}
      primary={
        isOnTheWay ? (
          <Button
            testID="confirm-delivery"
            label="Potvrdit převzetí"
            loading={busy}
            disabled={!online}
            onPress={ask}
          />
        ) : null
      }
    >
      {isOnTheWay && order.autoDeliveryAt ? (
        <Note>{`Pokud převzetí nepotvrdíte, potvrdíme ho automaticky ${dayAtEnd(order.autoDeliveryAt)}`}</Note>
      ) : null}
      {isOnTheWay && !online ? <Note>{OFFLINE_HINT}</Note> : null}
    </BottomBar>
  );
}

const canBeShipped = ({ status, paymentStatus }: Order) => status === 'new' && paymentStatus === 'paid';

function isInWallet({ status, fundsReleaseAt }: Order): boolean {
  return status === 'delivered' && Boolean(fundsReleaseAt && Date.parse(fundsReleaseAt) <= Date.now());
}

/** What is with the money of the sale. */
function moneyNote(order: Order): string | null {
  const { status, autoDeliveryAt } = order;
  if (status === 'shipped' && autoDeliveryAt) {
    return `Peníze se uvolní po převzetí, nejpozději ${dayAtEnd(autoDeliveryAt)}`;
  }
  return isInWallet(order) ? 'Peníze jsou v peněžence.' : null;
}

function SellerStep({ order }: { order: Order }) {
  const router = useRouter();
  const online = useOnline();
  const { id } = order;
  if (canBeShipped(order)) {
    return (
      <Button
        testID="ship"
        label="Označit jako odeslané"
        disabled={!online}
        onPress={() => {
          router.push({ pathname: '/account/sales/[id]/ship', params: { id } });
        }}
      />
    );
  }
  return (
    <Button
      testID="open-wallet"
      label="Peněženka"
      onPress={() => {
        router.push('/account/wallet');
      }}
    />
  );
}

function SellerActions({ order }: { order: Order }) {
  const online = useOnline();
  const { items } = order;
  const canShip = canBeShipped(order);
  const hasChat = items.some(({ conversationId }) => conversationId !== null);
  const note = moneyNote(order);
  if (!canShip && !hasChat && note === null) return null;
  return (
    <BottomBar
      testID="seller-actions"
      secondary={hasChat ? <ChatButton order={order} /> : null}
      primary={canShip || isInWallet(order) ? <SellerStep order={order} /> : null}
    >
      {note === null ? null : <Note>{note}</Note>}
      {canShip && !online ? <Note>{OFFLINE_HINT}</Note> : null}
    </BottomBar>
  );
}

/** Neither side can cancel (D2-8), so it is said where to turn. */
function adviceOf({ status, myRole }: Order): string | null {
  if (status === 'cancelled') return null;
  if (myRole === 'buyer') return 'S problémem se obraťte na prodejce v chatu.';
  return status === 'new'
    ? 'Nemůžete pár odeslat? Napište kupujícímu, objednávku může zrušit jen podpora SoleCheck.'
    : null;
}

const TITLES = { buyer: 'Detail objednávky', seller: 'Detail prodeje' } as const;

/** U3 Detail objednávky and U6 Detail prodeje (design.md § 6.6): one order, as `myRole` sees it. */
export function OrderScreen({ orderId, side }: { orderId: string; side: OrderSide }) {
  const query = useOrder(orderId);
  return (
    <OrderFrame
      title={TITLES[query.data?.myRole === 'seller' ? 'seller' : side]}
      testID="order-detail"
      query={query}
      people={({ myRole, buyer, seller }) => (
        <Text>{myRole === 'seller' ? `Kupující ${buyer.name}` : `Prodejce ${seller.name}`}</Text>
      )}
      notes={(order) => {
        const advice = adviceOf(order);
        return advice === null ? null : <Note>{advice}</Note>;
      }}
      actions={(order) =>
        order.myRole === 'seller' ? <SellerActions order={order} /> : <BuyerActions order={order} />
      }
    />
  );
}
