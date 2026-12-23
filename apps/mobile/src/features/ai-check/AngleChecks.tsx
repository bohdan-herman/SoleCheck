import type { AiCheck, ListingPhoto, PhotoAngle } from '@solecheck/contracts';
import { layout, radius, spacing, type ThemeColors } from '@solecheck/design/tokens';
import { Pressable, View } from 'react-native';
import { ANGLE_LABELS } from '../../labels/catalog';
import { CheckIcon, TriangleAlertIcon, XIcon, type LucideIcon } from '../../ui/icons';
import { Photo } from '../../ui/Photo';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';

type AngleCheck = AiCheck['angleChecks'][number];
type Mark = {
  icon: LucideIcon;
  tone: keyof Pick<ThemeColors, 'success' | 'warning' | 'danger'>;
  word: string;
};

const MARKS: Readonly<Record<AngleCheck['status'], Mark>> = {
  ok: { icon: CheckIcon, tone: 'success', word: 'v pořádku' },
  warn: { icon: TriangleAlertIcon, tone: 'warning', word: 'hůře čitelná' },
  unusable: { icon: XIcon, tone: 'danger', word: 'nepoužitelná' },
};
const MARK = 20;

type Props = {
  photos: readonly ListingPhoto[];
  checks: readonly AngleCheck[];
  onOpenAngle: (angle: PhotoAngle) => void;
};

/** The six photos with what the check said about each, for the seller and for the review (design.md § 8.6). */
export function AngleChecks({ photos, checks, onOpenAngle }: Props) {
  const colors = useColors();
  const { ai } = colors;
  return (
    <View testID="angle-checks" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }}>
      {checks.map(({ angle, status, noteCs }) => {
        const { icon: Icon, tone, word } = MARKS[status];
        const name = ANGLE_LABELS[angle];
        return (
          <Pressable
            key={angle}
            testID={`angle-${angle}`}
            accessibilityRole="imagebutton"
            accessibilityLabel={[`Fotka ${name}`, word, noteCs].filter((part) => part !== '').join(', ')}
            onPress={() => {
              onOpenAngle(angle);
            }}
            style={{ width: '28%', flexGrow: 1, gap: spacing[1] }}
          >
            <View>
              <Photo
                uri={photos.find((photo) => photo.angle === angle)?.thumbUrl ?? null}
                aspectRatio={1}
                rounded="md"
              />
              <View
                style={{
                  position: 'absolute',
                  right: spacing[1],
                  top: spacing[1],
                  width: MARK,
                  height: MARK,
                  borderRadius: radius.full,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors[tone].solid,
                }}
              >
                <Icon
                  size={layout.iconSize.sm}
                  strokeWidth={layout.iconStroke}
                  color={colors[tone].onSolid}
                />
              </View>
            </View>
            <Text variant="caption" color={ai.cardText}>
              {name}
            </Text>
            {noteCs === '' ? null : (
              <Text variant="caption" color={ai.cardTextSecondary}>
                {noteCs}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
