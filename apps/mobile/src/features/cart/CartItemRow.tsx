import type { UnavailableReason } from '@solecheck/contracts';
import { radius, spacing } from '@solecheck/design/tokens';
import { formatCount, formatCzk, formatSize, spokenSize } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';
import { CONDITION_LABELS } from '../../labels/catalog';
import type { CartItem } from '../../state/cart';
import { Badge, type BadgeTone } from '../../ui/Badge';
import { IconButton } from '../../ui/IconButton';
import {
  ClockIcon,
  EyeOffIcon,
  PackageIcon,
  TrashIcon,
  TriangleAlertIcon,
  type LucideIcon,
} from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { Thumb } from '../sell/Thumb';

const THUMB = 72;

type Look = { label: string; icon?: LucideIcon; tone?: BadgeTone; hint?: string };
const GONE: Look = { label: 'Už není v nabídce', icon: EyeOffIcon };
const REASONS: Record<UnavailableReason, Look> = {
  sold: { label: 'Prodáno', icon: PackageIcon, tone: 'inverse' },
  reserved: { label: 'Rezervováno', icon: ClockIcon, tone: 'warning', hint: 'Zkuste to za pár minut' },
  not_active: GONE,
  not_found: GONE,
  own_listing: { label: 'Váš inzerát' },
};
const PRICE_CHANGED: Look = { label: 'Cena změněna', icon: TriangleAlertIcon, tone: 'warning' };

type Props = {
  item: CartItem;
  isPriceChanged?: boolean;
  /** Why the pair cannot be bought; it stays in the cart until the buyer removes it. */
  reason?: UnavailableReason;
  onRemove: () => void;
};

/** One pair in K1 (design.md § 6.5). */
export function CartItemRow({ item, isPriceChanged = false, reason, onRemove }: Props) {
  const colors = useColors();
  const router = useRouter();
  const { listingId, title, sizeEu, condition, aiConditionScore, priceCzk, thumbUrl } = item;
  const look = reason === undefined ? (isPriceChanged ? PRICE_CHANGED : null) : REASONS[reason];
  const tone = reason === undefined ? 'primary' : 'secondary';
  const facts = (size: string) =>
    [
      size,
      condition === null ? null : CONDITION_LABELS[condition],
      aiConditionScore === null ? null : `AI ${aiConditionScore}/10`,
    ].filter((fact) => fact !== null);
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
        testID={`cart-item-${listingId}`}
        accessibilityRole="button"
        accessibilityLabel={[
          title,
          ...facts(spokenSize('EU', sizeEu)),
          `${formatCount(priceCzk)} korun`,
          look?.label,
          look?.hint,
        ]
          .filter(Boolean)
          .join(', ')}
        accessibilityHint="Zobrazí inzerát"
        onPress={() => {
          router.push({ pathname: '/listing/[id]', params: { id: listingId } });
        }}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing[3], padding: spacing[3] }}
      >
        <Thumb uri={thumbUrl} size={THUMB} />
        <View style={{ flex: 1, gap: spacing[0.5] }}>
          <Text variant="bodyStrong" tone={tone} numberOfLines={2}>
            {title}
          </Text>
          <Text variant="footnote" tone="secondary">
            {facts(formatSize('EU', sizeEu)).join(' · ')}
          </Text>
          <Text variant="price" tone={tone}>
            {formatCzk(priceCzk)}
          </Text>
          {look ? (
            <Badge
              label={look.label}
              {...(look.icon ? { icon: look.icon } : {})}
              {...(look.tone ? { tone: look.tone } : {})}
            />
          ) : null}
          {look?.hint ? (
            <Text variant="footnote" tone="secondary">
              {look.hint}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <IconButton
        testID={`cart-remove-${listingId}`}
        icon={TrashIcon}
        label={`Odebrat z košíku, ${title}`}
        onPress={onRemove}
      />
    </View>
  );
}
