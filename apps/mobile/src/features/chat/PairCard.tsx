import type { Conversation } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { isPublicListing } from '@solecheck/domain';
import { Pressable, View } from 'react-native';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { EyeOffIcon, PackageIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { Thumb } from '../sell/Thumb';
import { pairFacts } from './facts';

const THUMB = 48;

type Props = {
  conversation: Conversation;
  /** One line while the reader is among older messages. */
  collapsed: boolean;
  onOpen: () => void;
};

function Buy() {
  const toast = useToast();
  return (
    <Button
      testID="chat-buy"
      label="Koupit"
      size="sm"
      onPress={() => {
        // TODO(M5): put the pair into the cart and open K1, unless somebody has it reserved.
        toast('Připravujeme.');
      }}
    />
  );
}

/** The pair the conversation is about (design.md M2). */
export function PairCard({ conversation, collapsed, onOpen }: Props) {
  const colors = useColors();
  const { listing, myRole } = conversation;
  const { facts, price } = pairFacts(listing);
  const { status } = listing;
  const canBuy = status === 'active' && myRole === 'buyer';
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
      {canBuy ? <Buy /> : null}
      {status === 'sold' ? <Badge tone="inverse" icon={PackageIcon} label="Prodáno" /> : null}
      {isPublicListing(status) ? null : <Badge icon={EyeOffIcon} label="Staženo z prodeje" />}
    </View>
  );
}
