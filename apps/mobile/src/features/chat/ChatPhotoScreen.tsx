import { dark, layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton } from '../../ui/IconButton';
import { ImageOffIcon, XIcon } from '../../ui/icons';
import { ZoomablePhoto } from '../listing-detail/ZoomablePhoto';
import { useMessages } from './useChat';

type Props = { conversationId: string; messageId: string };

/** The photo of one message over the whole screen, like C6. One hidden meanwhile disappears. */
export function ChatPhotoScreen({ conversationId, messageId }: Props) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const { messages } = useMessages(conversationId, false);
  const url = messages.find(({ id }) => id === messageId)?.imageUrl ?? null;
  const close = () => {
    router.back();
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: dark.bg.canvas }}>
      <StatusBar style="light" />
      <View style={{ paddingHorizontal: spacing[2] }}>
        <IconButton
          testID="chat-photo-close"
          icon={XIcon}
          label="Zavřít"
          color={dark.text.primary}
          onPress={close}
        />
      </View>
      <View
        testID="chat-photo-area"
        onLayout={({ nativeEvent }) => {
          setHeight(nativeEvent.layout.height);
        }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}
      >
        {url === null ? (
          <ImageOffIcon
            size={layout.iconSize.xl}
            strokeWidth={layout.iconStroke}
            color={dark.text.secondary}
          />
        ) : height === 0 ? null : (
          <ZoomablePhoto
            testID="chat-photo"
            photo={{ url }}
            isPrivate
            width={width}
            height={height}
            label="Fotka ze zprávy"
            zoomed={zoomed}
            onZoomChange={setZoomed}
            onDismiss={close}
          />
        )}
      </View>
    </SafeAreaView>
  );
}
