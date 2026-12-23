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

function MarkBadge({ icon: Icon, tone }: Mark) {
  const colors = useColors();
  return (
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
      <Icon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={colors[tone].onSolid} />
    </View>
  );
}

type Props = {
  photos: readonly ListingPhoto[];
  /** Empty when the AI gave no answer: then only the photos are shown. */
  checks: readonly AngleCheck[];
  /** On the AI card, dark in both themes, or on the screen itself. */
  surface?: 'card' | 'screen';
  onOpenAngle: (angle: PhotoAngle) => void;
};

/** The six photos with what the check said about each, for the seller and for the review (design.md § 8.6). */
export function AngleChecks({ photos, checks, surface = 'card', onOpenAngle }: Props) {
  const colors = useColors();
  const [text, note] =
    surface === 'card'
      ? [colors.ai.cardText, colors.ai.cardTextSecondary]
      : [colors.text.primary, colors.text.secondary];
  return (
    <View testID="angle-checks" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }}>
      {photos.map(({ id, angle, thumbUrl }) => {
        const check = checks.find((item) => item.angle === angle);
        const mark = check && MARKS[check.status];
        const noteCs = check?.noteCs ?? '';
        const name = ANGLE_LABELS[angle];
        return (
          <Pressable
            key={id}
            testID={`angle-${angle}`}
            accessibilityRole="imagebutton"
            accessibilityLabel={[`Fotka ${name}`, mark?.word, noteCs].filter(Boolean).join(', ')}
            onPress={() => {
              onOpenAngle(angle);
            }}
            style={{ width: '28%', flexGrow: 1, gap: spacing[1] }}
          >
            <View>
              <Photo uri={thumbUrl} aspectRatio={1} rounded="md" />
              {mark ? <MarkBadge {...mark} /> : null}
            </View>
            <Text variant="caption" color={text}>
              {name}
            </Text>
            {noteCs === '' ? null : (
              <Text variant="caption" color={note}>
                {noteCs}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
