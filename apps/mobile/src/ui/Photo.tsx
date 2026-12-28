import { layout, radius } from '@solecheck/design/tokens';
import { Image } from 'expo-image';
import { useState } from 'react';
import { View } from 'react-native';
import { useMediaSource } from '../auth/useMediaSource';
import { ImageOffIcon } from './icons';
import { useColors } from './theme';

type Props = {
  uri: string | null;
  aspectRatio: number;
  rounded?: keyof typeof radius;
  /** Not open to everyone (a draft, a chat): loaded with the session and never kept on disk. */
  isPrivate?: boolean;
  /** `contain` shows all of it, with the neutral surface around; the default fills the frame. */
  fit?: 'cover' | 'contain';
  testID?: string;
};

/**
 * A listing photo filling its frame. One that is missing or fails to load
 * leaves the neutral surface with `image-off` (design.md § 5): seed listings
 * have no photos in storage at all. Its meaning is spoken by the parent.
 */
export function Photo({
  uri,
  aspectRatio,
  rounded = 'none',
  isPrivate = false,
  fit = 'cover',
  testID,
}: Props) {
  const colors = useColors();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const source = useMediaSource(uri ?? '', isPrivate);
  const missing = uri === null || uri === failedUri;
  return (
    <View
      testID={testID}
      style={{
        width: '100%',
        aspectRatio,
        borderRadius: radius[rounded],
        overflow: 'hidden',
        backgroundColor: colors.bg.photo,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {missing ? (
        <ImageOffIcon
          size={layout.iconSize.xl}
          strokeWidth={layout.iconStroke}
          color={colors.text.tertiary}
        />
      ) : (
        <Image
          source={source}
          cachePolicy={isPrivate ? 'memory' : 'disk'}
          // Lists reuse cells: without the key the previous pair's photo would flash.
          recyclingKey={uri}
          contentFit={fit}
          onError={() => {
            setFailedUri(uri);
          }}
          accessible={false}
          style={{ width: '100%', height: '100%' }}
          {...(testID === undefined ? {} : { testID: `${testID}-image` })}
        />
      )}
    </View>
  );
}
