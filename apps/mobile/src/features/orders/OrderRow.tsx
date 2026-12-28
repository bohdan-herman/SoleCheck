import type { Order } from '@solecheck/contracts';
import { radius, spacing } from '@solecheck/design/tokens';
import { formatCzk } from '@solecheck/domain';
import { Pressable, View } from 'react-native';
import { Badge } from '../../ui/Badge';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { Thumb } from '../sell/Thumb';
import { orderStatus } from './status';

/** So many photos fit beside the text. */
const MAX_THUMBS = 2;

type Props = {
  order: Order;
  title: string;
  /** Lines under it, also spoken. */
  details: readonly string[];
  hasThumbs?: boolean;
  onPress: () => void;
};

/** One order in a list (U2, U5, AD10): a photo of its pairs, what it is, its status and the sum. */
export function OrderRow({ order, title, details, hasThumbs = true, onPress }: Props) {
  const colors = useColors();
  const { id, items, totalCzk, myRole } = order;
  const status = orderStatus(order);
  const total = formatCzk(totalCzk);
  return (
    <Pressable
      testID={`order-${id}`}
      accessibilityRole="button"
      accessibilityLabel={[title, ...details, status.label, total].join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: spacing[3],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
      })}
    >
      {hasThumbs ? (
        <View style={{ gap: spacing[1] }}>
          {items.slice(0, MAX_THUMBS).map((item) => (
            <Thumb key={item.id} uri={item.thumbUrl} isPrivate={myRole !== 'buyer'} />
          ))}
        </View>
      ) : null}
      <View style={{ flex: 1, gap: spacing[1] }}>
        <Text variant="bodyStrong" numberOfLines={2}>
          {title}
        </Text>
        {details.map((detail) => (
          <Text key={detail} variant="footnote" tone="secondary">
            {detail}
          </Text>
        ))}
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: spacing[2],
          }}
        >
          <Badge {...status} />
          <Text variant="price">{total}</Text>
        </View>
      </View>
    </Pressable>
  );
}
