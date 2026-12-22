import type { OtherSize } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCount, formatCzk, formatSize, spokenSize } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, View } from 'react-native';
import { CONDITION_LABELS } from '../../labels/catalog';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';

const CARD_WIDTH = 120;

/** «Další nabídky tohoto modelu»: other pairs of the model; the API gives them without photos. */
export function OtherOffers({ offers }: { offers: readonly OtherSize[] }) {
  const colors = useColors();
  const router = useRouter();
  if (offers.length === 0) return null;
  return (
    <View testID="other-offers" style={{ gap: spacing[3], marginHorizontal: -layout.gutter }}>
      <View style={{ paddingHorizontal: layout.gutter }}>
        <Text variant="title3" accessibilityRole="header">
          Další nabídky tohoto modelu
        </Text>
      </View>
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        data={offers}
        keyExtractor={({ listingId }) => listingId}
        contentContainerStyle={{ gap: spacing[3], paddingHorizontal: layout.gutter }}
        renderItem={({ item }) => {
          const condition = CONDITION_LABELS[item.condition];
          return (
            <Pressable
              testID={`offer-${item.listingId}`}
              accessibilityRole="button"
              accessibilityLabel={`Velikost ${spokenSize('EU', item.sizeEu)}, ${formatCount(item.priceCzk)} korun, ${condition.toLowerCase()}`}
              onPress={() => {
                router.push({ pathname: '/listing/[id]', params: { id: item.listingId } });
              }}
              style={{
                width: CARD_WIDTH,
                gap: spacing[1],
                padding: spacing[3],
                borderRadius: radius.lg,
                borderWidth: 1,
                borderColor: colors.border.default,
                backgroundColor: colors.bg.raised,
              }}
            >
              <Text variant="bodyStrong">{formatSize('EU', item.sizeEu)}</Text>
              <Text variant="price">{formatCzk(item.priceCzk)}</Text>
              <Text variant="footnote" tone="secondary">
                {condition}
              </Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}
