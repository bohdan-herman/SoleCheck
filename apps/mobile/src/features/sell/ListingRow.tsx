import type { MyListingSummary } from '@solecheck/contracts';
import { radius, spacing } from '@solecheck/design/tokens';
import { isPublicListing } from '@solecheck/domain';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { IconButton } from '../../ui/IconButton';
import { EllipsisIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { Thumb } from './Thumb';

type Props = {
  listing: MyListingSummary;
  /** The second line, also spoken. */
  detail: string;
  /** Under it, e.g. a status badge; `spoken` says the same in words. */
  children?: ReactNode;
  spoken?: string;
  onPress: () => void;
  /** Actions of the row: a long press or «⋯», which also works for a screen reader. */
  onMenu?: (() => void) | undefined;
};

/** One of the seller's own listings (P0, U4). */
export function ListingRow({ listing, detail, children, spoken, onPress, onMenu }: Props) {
  const colors = useColors();
  const { model, colorway } = listing.product;
  const name = `${model} ${colorway}`;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
        paddingRight: spacing[1],
      }}
    >
      <Pressable
        testID={`my-listing-${listing.id}`}
        accessibilityRole="button"
        accessibilityLabel={[name, detail, spoken].filter(Boolean).join(', ')}
        onPress={onPress}
        onLongPress={onMenu}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3] }}
      >
        <Thumb uri={listing.thumbUrl} isPrivate={!isPublicListing(listing.status)} />
        <View style={{ flex: 1, gap: spacing[0.5] }}>
          <Text variant="bodyStrong" numberOfLines={2}>
            {name}
          </Text>
          <Text variant="footnote" tone="secondary">
            {detail}
          </Text>
          {children}
        </View>
      </Pressable>
      {onMenu ? (
        <IconButton
          testID={`my-listing-menu-${listing.id}`}
          icon={EllipsisIcon}
          label={`Možnosti, ${name}`}
          onPress={onMenu}
        />
      ) : null}
    </View>
  );
}
