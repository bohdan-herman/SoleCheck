import type { ListingCard as ListingCardData } from '@solecheck/contracts';
import { spacing, typography } from '@solecheck/design/tokens';
import { formatCount, formatCzk, formatSize, spokenSize } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { memo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { CONDITION_LABELS } from '../../labels/catalog';
import { Badge } from '../../ui/Badge';
import { ClockIcon } from '../../ui/icons';
import { Photo } from '../../ui/Photo';
import { PressableScale } from '../../ui/PressableScale';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { AiScoreBadge } from './AiScoreBadge';

const TITLE_LINES = 2;

/** The card is one element for a screen reader: everything on it in one sentence (design.md § 8.5). */
function spokenCard(listing: ListingCardData): string {
  const { product, sizeEu, condition, priceCzk, aiConditionScore, isReserved } = listing;
  return [
    `${product.model} ${product.colorway}`,
    sizeEu === null ? null : `velikost ${spokenSize('EU', sizeEu)}`,
    condition === null ? null : CONDITION_LABELS[condition].toLowerCase(),
    priceCzk === null ? null : `${formatCount(priceCzk)} korun`,
    aiConditionScore === null ? null : `ověřeno AI, stav ${aiConditionScore} z 10`,
    isReserved ? 'rezervováno' : null,
  ]
    .filter((part) => part !== null)
    .join(', ');
}

function details({ sizeEu, condition }: ListingCardData): string {
  return [
    // Always EU: the card has no gender, without which US or UK would be a guess.
    sizeEu === null ? null : formatSize('EU', sizeEu),
    condition === null ? null : CONDITION_LABELS[condition].toLowerCase(),
  ]
    .filter((part) => part !== null)
    .join(' · ');
}

/** A pair in the C1 grid (design.md § 8.5). */
export const ListingCard = memo(function ListingCard({ listing }: { listing: ListingCardData }) {
  const router = useRouter();
  // Prices of a row stay on one line, so the name always takes two lines.
  const { fontScale } = useWindowDimensions();
  const titleHeight = typography.bodyStrong.lineHeight * TITLE_LINES * fontScale;
  return (
    <PressableScale
      testID={`listing-${listing.id}`}
      accessibilityRole="button"
      accessibilityLabel={spokenCard(listing)}
      onPress={() => {
        router.push({ pathname: '/listing/[id]', params: { id: listing.id } });
      }}
    >
      <View>
        <Photo uri={listing.thumbUrl} aspectRatio={1} rounded="lg" testID={`photo-${listing.id}`} />
        {listing.aiConditionScore === null ? null : (
          <View style={{ position: 'absolute', top: spacing[2], left: spacing[2] }}>
            <AiScoreBadge score={listing.aiConditionScore} />
          </View>
        )}
        {listing.isReserved ? (
          <View style={{ position: 'absolute', bottom: spacing[2], left: spacing[2] }}>
            <Badge label="Rezervováno" icon={ClockIcon} tone="warning" />
          </View>
        ) : null}
      </View>
      <View style={{ paddingTop: spacing[2], gap: spacing[0.5] }}>
        <View style={{ minHeight: titleHeight }}>
          <Text variant="bodyStrong" numberOfLines={TITLE_LINES}>
            {`${listing.product.model} ${listing.product.colorway}`}
          </Text>
        </View>
        <Text variant="footnote" tone="secondary">
          {details(listing)}
        </Text>
        {listing.priceCzk === null ? null : <Text variant="price">{formatCzk(listing.priceCzk)}</Text>}
      </View>
    </PressableScale>
  );
});

/** The same geometry while the grid loads. */
export function ListingCardSkeleton() {
  return (
    <Skeleton testID="card-skeleton">
      <SkeletonBlock aspectRatio={1} rounded="lg" />
      <View style={{ paddingTop: spacing[2], gap: spacing[2] }}>
        <SkeletonBlock height={typography.bodyStrong.fontSize} />
        <SkeletonBlock height={typography.bodyStrong.fontSize} width="60%" />
        <SkeletonBlock height={typography.footnote.fontSize} width="50%" />
        <SkeletonBlock height={typography.price.fontSize} width="40%" />
      </View>
    </Skeleton>
  );
}
