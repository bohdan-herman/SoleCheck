import type { Order } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { formatCzk, formatSize } from '@solecheck/domain';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Badge } from '../../ui/Badge';
import { Copyable } from '../../ui/Copyable';
import { Section } from '../../ui/Section';
import { StatusTimeline } from '../../ui/StatusTimeline';
import { Text } from '../../ui/Text';
import { TotalLine } from '../cart/CartTotals';
import { CARRIERS } from '../checkout/carriers';
import { Thumb } from '../sell/Thumb';
import { orderStatus, orderSteps } from './status';

function Timeline({ order }: { order: Order }) {
  const { trackingNumber, displayNumber } = order;
  const steps = orderSteps(order, new Date()).map((step) =>
    step.label === 'Odesláno' && trackingNumber
      ? { ...step, extra: <Copyable label="Číslo zásilky" value={trackingNumber} /> }
      : step,
  );
  return (
    <Section title={`Objednávka ${displayNumber}`}>
      <Badge {...orderStatus(order)} testID="order-status" />
      <StatusTimeline testID="order-timeline" steps={steps} />
    </Section>
  );
}

function Pairs({ order: { items, myRole } }: { order: Order }) {
  return (
    <Section title={items.length === 1 ? 'Pár' : 'Páry'}>
      {items.map(({ id, title, sizeEu, priceCzk, thumbUrl }) => (
        <View key={id} accessible style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}>
          <Thumb uri={thumbUrl} isPrivate={myRole !== 'buyer'} />
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong">{title}</Text>
            <Text variant="footnote" tone="secondary">
              {`${formatSize('EU', sizeEu)} · ${formatCzk(priceCzk)}`}
            </Text>
          </View>
        </View>
      ))}
    </Section>
  );
}

/** Whoever sends the parcel copies all of it; to the buyer it only says where to go for it. */
function Delivery({ order }: { order: Order }) {
  const { shippingMethod, shippingAddress, recipient, myRole } = order;
  const carrier = CARRIERS[shippingMethod].name;
  if (myRole === 'buyer') {
    return (
      <Section title="Doručení" testID="order-delivery">
        <View accessible>
          <Text variant="bodyStrong">{carrier}</Text>
          <Text>{shippingAddress}</Text>
        </View>
      </Section>
    );
  }
  return (
    <Section title="Kam poslat" testID="order-delivery">
      <Text variant="bodyStrong">{carrier}</Text>
      <Copyable label="Výdejní místo" value={shippingAddress} />
      <Copyable label="Jméno" value={recipient.name} />
      <Copyable label="Telefon" value={recipient.phone} />
      <Copyable label="E-mail" value={recipient.email} />
    </Section>
  );
}

function Totals({ order: { itemsCzk, shippingCzk, totalCzk } }: { order: Order }) {
  return (
    <Section title="Cena">
      <View style={{ gap: spacing[1] }}>
        <TotalLine name="Zboží">
          <Text variant="callout">{formatCzk(itemsCzk)}</Text>
        </TotalLine>
        <TotalLine name="Doprava">
          <Text variant="callout">{formatCzk(shippingCzk)}</Text>
        </TotalLine>
        <TotalLine name="Celkem">
          <Text variant="price">{formatCzk(totalCzk)}</Text>
        </TotalLine>
      </View>
    </Section>
  );
}

/** What everybody who may see an order sees of it (U3, U6, AD11); `people` says who is on its other side. */
export function OrderFacts({ order, people }: { order: Order; people: ReactNode }) {
  return (
    <>
      <Timeline order={order} />
      {people}
      <Pairs order={order} />
      <Delivery order={order} />
      <Totals order={order} />
    </>
  );
}
