import type { CheckoutQuote } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { formatCzk } from '@solecheck/domain';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../../ui/Text';

/** One sum of a purchase: «Doprava 100 Kč». */
export function TotalLine({ name, children }: { name: string; children: ReactNode }) {
  return (
    <View accessible style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing[4] }}>
      <Text variant="callout" tone="secondary">
        {name}
      </Text>
      {children}
    </View>
  );
}

/** «Doprava 2 × 100 Kč»: every seller sends their own parcel (D2-4). */
function shippingText({ groups, shippingCzk }: CheckoutQuote): string {
  const [first] = groups;
  if (!first || groups.length === 1) return formatCzk(shippingCzk);
  return `${groups.length} × ${formatCzk(first.shippingCzk)}`;
}

/** What the purchase costs, as the server counted it. */
export function CartTotals({ quote }: { quote: CheckoutQuote }) {
  return (
    <View testID="cart-totals" style={{ gap: spacing[1] }}>
      <TotalLine name="Zboží">
        <Text variant="callout">{formatCzk(quote.itemsCzk)}</Text>
      </TotalLine>
      <TotalLine name="Doprava">
        <Text variant="callout">{shippingText(quote)}</Text>
      </TotalLine>
      {quote.groups.length > 1 ? (
        <Text variant="footnote" tone="secondary">
          Každý prodejce posílá zvlášť.
        </Text>
      ) : null}
      <TotalLine name="Celkem">
        <Text variant="price">{formatCzk(quote.totalCzk)}</Text>
      </TotalLine>
    </View>
  );
}
