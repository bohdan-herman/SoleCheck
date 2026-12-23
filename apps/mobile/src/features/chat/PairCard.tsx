import type { Conversation } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { isPublicListing } from '@solecheck/domain';
import { Pressable, View } from 'react-native';
import { useCartItems } from '../../state/cart';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ClockIcon, EyeOffIcon, PackageIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { useAddToCart, useOpenCart } from '../cart/useAddToCart';
import { Thumb } from '../sell/Thumb';
import { pairFacts } from './facts';

const THUMB = 48;

type Props = {
  conversation: Conversation;
  /** One line while the reader is among older messages. */
  collapsed: boolean;
  onOpen: () => void;
};

function Buy({ conversation: { listing, seller } }: { conversation: Conversation }) {
  const addToCart = useAddToCart();
  const openCart = useOpenCart();
  const buy = async () => {
    const { id: listingId, title, sizeEu, aiConditionScore, priceCzk, thumbUrl } = listing;
    const item = { listingId, title, sizeEu, condition: null, aiConditionScore, priceCzk, thumbUrl };
    if ((await addToCart({ ...item, seller: { id: seller.id, name: seller.name } })) !== null) openCart();
  };
  return <Button testID="chat-buy" label="Koupit" size="sm" onPress={() => void buy()} />;
}

/** The pair the conversation is about (design.md M2). */
export function PairCard({ conversation, collapsed, onOpen }: Props) {
  const colors = useColors();
  const { listing, myRole } = conversation;
  const { facts, price } = pairFacts(listing);
  const { status } = listing;
  const isInCart = useCartItems()?.some(({ listingId }) => listingId === listing.id) ?? false;
  // The reservation may be the reader's own: what is in the cart already is for the cart to explain.
  const canBuy = status === 'active' && myRole === 'buyer' && (!listing.isReserved || isInCart);
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        marginHorizontal: layout.gutter,
        padding: collapsed ? spacing[2] : spacing[3],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <Pressable
        testID="chat-pair"
        accessibilityRole="button"
        accessibilityLabel={[listing.title, facts, price].join(', ')}
        accessibilityHint="Zobrazí inzerát"
        onPress={onOpen}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[3] }}
      >
        {collapsed ? null : (
          <Thumb uri={listing.thumbUrl} size={THUMB} isPrivate={!isPublicListing(status)} />
        )}
        <View style={{ flex: 1 }}>
          <Text variant="subhead" numberOfLines={collapsed ? 1 : 2}>
            {listing.title}
          </Text>
          {collapsed ? null : (
            <Text variant="footnote" tone="secondary">
              {`${facts} · `}
              <Text variant="bodyStrong">{price}</Text>
            </Text>
          )}
        </View>
      </Pressable>
      {canBuy ? <Buy conversation={conversation} /> : null}
      {status === 'active' && listing.isReserved && !canBuy ? (
        <Badge tone="warning" icon={ClockIcon} label="Rezervováno" />
      ) : null}
      {status === 'sold' ? <Badge tone="inverse" icon={PackageIcon} label="Prodáno" /> : null}
      {isPublicListing(status) ? null : <Badge icon={EyeOffIcon} label="Staženo z prodeje" />}
    </View>
  );
}
