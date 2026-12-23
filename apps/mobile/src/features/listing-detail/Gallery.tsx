import type { ListingPhoto } from '@solecheck/contracts';
import { elevation, radius, spacing } from '@solecheck/design/tokens';
import { useState } from 'react';
import { FlatList, Pressable, useWindowDimensions, View } from 'react-native';
import { ANGLE_LABELS } from '../../labels/catalog';
import { Photo } from '../../ui/Photo';
import { Text } from '../../ui/Text';
import { useUiTheme } from '../../ui/theme';

/** design.md C5.1: 4:3, but never more than 55 % of the screen. */
const ASPECT = 4 / 3;
const MAX_SCREEN_SHARE = 0.55;

type Props = {
  photos: readonly ListingPhoto[];
  /** Not open to everyone, see `Photo`. */
  isPrivate: boolean;
  onOpen: (position: number) => void;
};

/** The photos of a listing, swiped sideways; a tap opens C6 at the same one. */
export function Gallery({ photos, isPrivate, onOpen }: Props) {
  const { colors, scheme } = useUiTheme();
  const { width, height: screenHeight } = useWindowDimensions();
  const height = Math.min(width / ASPECT, screenHeight * MAX_SCREEN_SHARE);
  const [index, setIndex] = useState(0);
  if (photos.length === 0) return <Photo uri={null} aspectRatio={width / height} testID="gallery-empty" />;
  return (
    <View>
      <FlatList
        testID="gallery"
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        data={photos}
        keyExtractor={({ id }) => id}
        getItemLayout={(_, item) => ({ length: width, offset: width * item, index: item })}
        onMomentumScrollEnd={({ nativeEvent }) => {
          setIndex(Math.round(nativeEvent.contentOffset.x / width));
        }}
        renderItem={({ item, index: position }) => (
          <Pressable
            testID={`gallery-${position}`}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Fotka ${position + 1} ze ${photos.length}, ${ANGLE_LABELS[item.angle]}`}
            onPress={() => {
              onOpen(position);
            }}
            style={{ width, height }}
          >
            <Photo
              uri={item.url}
              aspectRatio={width / height}
              isPrivate={isPrivate}
              testID={`gallery-photo-${position}`}
            />
          </Pressable>
        )}
      />
      <View
        pointerEvents="none"
        // The photo's own label already says which one it is.
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{
          position: 'absolute',
          right: spacing[3],
          bottom: spacing[3],
          borderRadius: radius.full,
          backgroundColor: colors.bg.raised,
          paddingHorizontal: spacing[2],
          paddingVertical: spacing[1],
          ...elevation[scheme].level1,
        }}
      >
        <Text variant="caption" testID="gallery-page">
          {`${index + 1} / ${photos.length}`}
        </Text>
      </View>
    </View>
  );
}
