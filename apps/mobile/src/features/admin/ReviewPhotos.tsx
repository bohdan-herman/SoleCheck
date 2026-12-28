import type { AiCheck, ListingPhoto, PhotoAngle } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ANGLE_LABELS } from '../../labels/catalog';
import { Photo } from '../../ui/Photo';
import { Text } from '../../ui/Text';
import { MarkBadge, markOf } from '../ai-check/AngleChecks';

type Props = {
  photos: readonly ListingPhoto[];
  checks: AiCheck['angleChecks'];
  onOpenAngle: (angle: PhotoAngle) => void;
};

/** One of the two pictures, whole: cropping could hide what is different. */
function Picture({
  uri,
  caption,
  testID,
  mark,
}: {
  uri: string;
  caption: string;
  testID: string;
  mark?: ReactNode;
}) {
  return (
    <View style={{ flex: 1, gap: spacing[1] }}>
      <View>
        <Photo uri={uri} aspectRatio={1} rounded="md" fit="contain" isPrivate testID={testID} />
        {mark}
      </View>
      <Text variant="caption" tone="secondary">
        {caption}
      </Text>
    </View>
  );
}

/**
 * Every photo next to its preview (docs/security/review-m8.md, SEC-003). The
 * app of the seller sends both, and the AI looks only at the photo, while
 * buyers see the preview in the catalogue: until the server makes previews by
 * itself, a person has to see that the two are the same.
 */
export function ReviewPhotos({ photos, checks, onOpenAngle }: Props) {
  return (
    <View testID="review-photos" style={{ gap: spacing[4] }}>
      <Text variant="footnote" tone="secondary">
        Náhled vidí kupující v katalogu. Musí ukazovat totéž co fotka.
      </Text>
      {photos.map(({ id, angle, url, thumbUrl }) => {
        const check = checks.find((item) => item.angle === angle);
        const mark = check && markOf(check);
        const name = ANGLE_LABELS[angle];
        return (
          <Pressable
            key={id}
            testID={`angle-${angle}`}
            accessibilityRole="imagebutton"
            accessibilityLabel={[`Fotka a náhled ${name}`, mark?.word, check?.noteCs]
              .filter(Boolean)
              .join(', ')}
            onPress={() => {
              onOpenAngle(angle);
            }}
            style={{ gap: spacing[2] }}
          >
            <Text variant="bodyStrong">{name}</Text>
            <View style={{ flexDirection: 'row', gap: spacing[3] }}>
              <Picture
                uri={url}
                caption="Fotka"
                testID={`photo-${angle}`}
                mark={mark ? <MarkBadge {...mark} /> : null}
              />
              <Picture uri={thumbUrl} caption="Náhled" testID={`preview-${angle}`} />
            </View>
            {check?.noteCs ? (
              <Text variant="caption" tone="secondary">
                {check.noteCs}
              </Text>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
