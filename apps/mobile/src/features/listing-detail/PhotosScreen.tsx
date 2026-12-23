import type { ListingDetail, ListingPhoto } from '@solecheck/contracts';
import { dark, layout, spacing } from '@solecheck/design/tokens';
import { isPublicListing } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ANGLE_LABELS } from '../../labels/catalog';
import { IconButton } from '../../ui/IconButton';
import { ImageOffIcon, XIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { severityLabel } from './ai-text';
import { useListing } from './useListing';
import { ZoomablePhoto } from './ZoomablePhoto';

type PagesProps = { listing: ListingDetail; initialPosition: number; onClose: () => void };

function Pages({ listing, initialPosition, onClose }: PagesProps) {
  const { photos, aiCard } = listing;
  const { width } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const [index, setIndex] = useState(Math.min(Math.max(Math.trunc(initialPosition), 0), photos.length - 1));
  const [zoomed, setZoomed] = useState(false);
  const pages = useRef<FlatList<ListingPhoto>>(null);
  const current = photos[index];
  if (!current) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ImageOffIcon size={layout.iconSize.xl} strokeWidth={layout.iconStroke} color={dark.text.secondary} />
      </View>
    );
  }
  const defects = aiCard?.defects.filter((defect) => defect.angle === current.angle) ?? [];
  const step = (direction: 1 | -1) => {
    const next = index + direction;
    if (next < 0 || next >= photos.length) return;
    pages.current?.scrollToIndex({ index: next, animated: false });
    setIndex(next);
  };
  return (
    <>
      <View
        testID="photos-area"
        style={{ flex: 1 }}
        onLayout={({ nativeEvent }) => {
          setHeight(nativeEvent.layout.height);
        }}
      >
        {height === 0 ? null : (
          <FlatList
            ref={pages}
            testID="photos"
            horizontal
            pagingEnabled
            // A zoomed photo moves under the finger instead of turning the page.
            scrollEnabled={!zoomed}
            showsHorizontalScrollIndicator={false}
            data={photos}
            keyExtractor={({ id }) => id}
            initialScrollIndex={index}
            getItemLayout={(_, item) => ({ length: width, offset: width * item, index: item })}
            onMomentumScrollEnd={({ nativeEvent }) => {
              setIndex(Math.round(nativeEvent.contentOffset.x / width));
            }}
            renderItem={({ item, index: position }) => (
              <ZoomablePhoto
                testID={`photo-${position}`}
                photo={item}
                isPrivate={!isPublicListing(listing.status)}
                width={width}
                height={height}
                label={`Fotka ${position + 1} ze ${photos.length}, ${ANGLE_LABELS[item.angle]}`}
                zoomed={zoomed && position === index}
                onZoomChange={setZoomed}
                onDismiss={onClose}
                onStep={step}
              />
            )}
          />
        )}
      </View>
      <View style={{ padding: layout.gutter, gap: spacing[1], alignItems: 'center' }}>
        <Text variant="subhead" color={dark.text.primary} testID="photos-caption">
          {`${ANGLE_LABELS[current.angle]} · ${index + 1}/${photos.length}`}
        </Text>
        {defects.map((defect, position) => (
          <Text key={`${defect.code}-${position}`} variant="footnote" color={dark.text.secondary}>
            {`${defect.labelCs} · ${severityLabel(defect.severity)}`}
          </Text>
        ))}
      </View>
    </>
  );
}

/** C6 Galerie: black in both themes, opened at the photo the reader came from. */
export function PhotosScreen({ id, initialPosition }: { id: string; initialPosition: number }) {
  const router = useRouter();
  const { query } = useListing(id);
  const close = () => {
    router.back();
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: dark.bg.canvas }}>
      <StatusBar style="light" />
      <View style={{ paddingHorizontal: spacing[2] }}>
        <IconButton
          testID="photos-close"
          icon={XIcon}
          label="Zavřít"
          color={dark.text.primary}
          onPress={close}
        />
      </View>
      {query.data ? (
        <Pages listing={query.data} initialPosition={initialPosition} onClose={close} />
      ) : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          {query.isError ? (
            <TextButton label="Zkusit znovu" color={dark.text.primary} onPress={() => void query.refetch()} />
          ) : (
            <ActivityIndicator accessibilityLabel="Načítání" color={dark.text.primary} />
          )}
        </View>
      )}
    </SafeAreaView>
  );
}
