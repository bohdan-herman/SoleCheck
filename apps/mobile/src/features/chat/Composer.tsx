import { MESSAGE_MAX } from '@solecheck/contracts';
import { layout, opacity, radius, spacing, typography } from '@solecheck/design/tokens';
import { useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';
import { usePhotoSources } from '../../media/usePhotoSources';
import { useOnline } from '../../net/online';
import { useActionMenu } from '../../ui/ActionMenu';
import { IconButton } from '../../ui/IconButton';
import { ArrowUpIcon, CircleAlertIcon, PlusIcon, XIcon } from '../../ui/icons';
import { Photo } from '../../ui/Photo';
import { Text } from '../../ui/Text';
import { useUiTheme } from '../../ui/theme';
import type { NewMessage } from './useChat';
import { sendable, useChatPhoto, type ChatPhoto } from './useChatPhoto';

const LINES = 5;
const BUTTON = 44;
const CHIP = 64;

type ChipProps = { photo: ChatPhoto; onRetry: () => void; onRemove: () => void };

/** The chosen photo above the text, with the state of its upload. */
function PhotoChip({ photo, onRetry, onRemove }: ChipProps) {
  const { colors } = useUiTheme();
  const canRetry = photo.phase === 'failed' && photo.prepared !== null;
  const state = { sending: 'nahrává se', ready: 'nahráno', failed: 'nenahráno' }[photo.phase];
  return (
    <View
      testID="composer-photo"
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingBottom: spacing[2] }}
    >
      <View accessible accessibilityLabel={`Fotka, ${state}`} style={{ width: CHIP }}>
        <Photo uri={photo.uri} aspectRatio={1} rounded="md" />
        {photo.phase === 'ready' ? null : (
          <View
            style={{
              position: 'absolute',
              width: CHIP,
              height: CHIP,
              borderRadius: radius.md,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.bg.scrim,
            }}
          >
            {photo.phase === 'sending' ? (
              <ActivityIndicator color={colors.accent.solid} />
            ) : (
              <CircleAlertIcon
                size={layout.iconSize.md}
                strokeWidth={layout.iconStroke}
                color={colors.accent.solid}
              />
            )}
          </View>
        )}
      </View>
      <View style={{ flex: 1 }}>
        {photo.phase === 'failed' ? (
          <Text variant="footnote" tone="danger" accessibilityLiveRegion="polite">
            {photo.message}
          </Text>
        ) : null}
        {canRetry ? (
          <Pressable testID="composer-photo-retry" accessibilityRole="button" onPress={onRetry} hitSlop={12}>
            <Text variant="buttonSmall">Zkusit znovu</Text>
          </Pressable>
        ) : null}
      </View>
      <IconButton testID="composer-photo-remove" icon={XIcon} label="Odebrat fotku" onPress={onRemove} />
    </View>
  );
}

function SendButton({ disabled, onPress }: { disabled: boolean; onPress: () => void }) {
  const { colors } = useUiTheme();
  return (
    <Pressable
      testID="composer-send"
      accessibilityRole="button"
      accessibilityLabel="Odeslat"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: BUTTON,
        height: BUTTON,
        borderRadius: radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? colors.accent.solidPressed : colors.accent.solid,
        opacity: disabled ? opacity.disabled : 1,
      })}
    >
      <ArrowUpIcon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={colors.accent.onSolid} />
    </Pressable>
  );
}

type Props = { conversationId: string; onSend: (message: NewMessage) => void };

/** Writing a message (design.md M2): «+», the text and the button to send. */
export function Composer({ conversationId, onSend }: Props) {
  const { colors, fontsLoaded } = useUiTheme();
  const online = useOnline();
  const { menu, openMenu } = useActionMenu();
  const sourcesFor = usePhotoSources();
  const { photo, add, retry, clear } = useChatPhoto(conversationId);
  const [text, setText] = useState('');
  const body = text.trim();
  const ready = sendable(photo);
  const canSend = online && (photo === null ? body !== '' : ready !== null);

  const send = () => {
    onSend({ body: body === '' ? null : body, photo: ready });
    setText('');
    clear();
  };

  return (
    <View
      testID="composer"
      style={{
        paddingHorizontal: layout.gutter,
        paddingVertical: spacing[2],
        borderTopWidth: 1,
        borderTopColor: colors.border.default,
        backgroundColor: colors.bg.canvas,
      }}
    >
      {photo ? <PhotoChip photo={photo} onRetry={retry} onRemove={clear} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: spacing[2] }}>
        <IconButton
          testID="composer-add"
          icon={PlusIcon}
          label="Přidat fotku"
          disabled={!online}
          onPress={() => {
            openMenu({ title: 'Přidat fotku', items: sourcesFor((picked) => void add(picked)) });
          }}
        />
        <TextInput
          testID="composer-text"
          accessibilityLabel="Zpráva"
          multiline
          value={text}
          onChangeText={setText}
          editable={online}
          maxLength={MESSAGE_MAX}
          placeholder={online ? 'Napište zprávu…' : 'Jste offline'}
          placeholderTextColor={colors.text.tertiary}
          style={{
            flex: 1,
            minHeight: BUTTON,
            maxHeight: typography.body.lineHeight * LINES + spacing[3] * 2,
            borderRadius: radius.lg,
            backgroundColor: colors.bg.control,
            color: colors.text.primary,
            fontSize: typography.body.fontSize,
            lineHeight: typography.body.lineHeight,
            paddingHorizontal: spacing[3],
            paddingVertical: spacing[3],
            ...(fontsLoaded ? { fontFamily: typography.body.fontFamily } : {}),
          }}
        />
        <SendButton disabled={!canSend} onPress={send} />
      </View>
      {text === '' ? null : (
        <Text variant="caption" tone="tertiary" align="right" testID="composer-count">
          {`${text.length}/${MESSAGE_MAX}`}
        </Text>
      )}
      {menu}
    </View>
  );
}
