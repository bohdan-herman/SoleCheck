import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatTime } from '@solecheck/domain';
import { Pressable, View } from 'react-native';
import { CheckCheckIcon, CheckIcon, CircleAlertIcon, ClockIcon, type LucideIcon } from '../../ui/icons';
import { Photo } from '../../ui/Photo';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { slopFor } from '../../ui/touch';
import type { ChatMessage, DeliveryStatus } from './feed';

const MAX_WIDTH = '78%';
const PHOTO = 240;
export const HIDDEN_TEXT = 'Zpráva byla skryta moderátorem';

const STATUS: Record<Exclude<DeliveryStatus, 'failed'>, { icon: LucideIcon; label: string }> = {
  sending: { icon: ClockIcon, label: 'Odesílá se' },
  sent: { icon: CheckIcon, label: 'Odesláno' },
  read: { icon: CheckCheckIcon, label: 'Přečteno' },
};

type Props = {
  message: ChatMessage;
  /** Who wrote it, for a screen reader. */
  author: string;
  onRetry: () => void;
  onOpenPhoto: () => void;
  onLongPress: () => void;
};

/** The time and, under my own messages, how far they have got; in words, not only by an icon. */
function Meta({ message, color }: { message: ChatMessage; color: string }) {
  const { status } = message;
  const known = status === null || status === 'failed' ? null : STATUS[status];
  const Icon = known?.icon;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: spacing[1] }}>
      <Text variant="caption" color={color}>
        {formatTime(new Date(message.createdAt))}
      </Text>
      {known && Icon ? (
        <>
          <Icon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={color} />
          <Text variant="caption" color={color}>
            {known.label}
          </Text>
        </>
      ) : null}
    </View>
  );
}

function RetryRow({ onRetry, testID }: { onRetry: () => void; testID: string }) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel="Neodesláno, zkusit znovu"
      onPress={onRetry}
      hitSlop={slopFor(layout.iconSize.md)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[1] }}
    >
      <CircleAlertIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={colors.danger.text} />
      <Text variant="footnote" tone="danger">
        Neodesláno · Zkusit znovu
      </Text>
    </Pressable>
  );
}

function spoken({ body, photo, isHidden, createdAt, status }: ChatMessage, author: string): string {
  const content = isHidden ? HIDDEN_TEXT : [photo ? 'Fotka' : null, body].filter(Boolean).join(', ');
  const state = status === null || status === 'failed' ? null : STATUS[status].label;
  return [`${author}: ${content}`, formatTime(new Date(createdAt)), state].filter(Boolean).join(', ');
}

/** design.md § 8.13 `ChatBubble`: mine on the right, theirs on the left, the corner towards the writer sharp. */
export function Bubble({ message, author, onRetry, onOpenPhoto, onLongPress }: Props) {
  const colors = useColors();
  const { key, isMine, body, photo, isHidden, isReported, status } = message;
  const { mineBg, mineFg, mineMeta, theirsBg, theirsFg } = colors.chat;
  const [bg, fg, meta] = isMine ? [mineBg, mineFg, mineMeta] : [theirsBg, theirsFg, colors.text.secondary];
  return (
    <View
      style={{
        maxWidth: MAX_WIDTH,
        alignSelf: isMine ? 'flex-end' : 'flex-start',
        alignItems: isMine ? 'flex-end' : 'flex-start',
        gap: spacing[1],
      }}
    >
      <Pressable
        testID={`message-${key}`}
        accessible
        accessibilityLabel={spoken(message, author)}
        {...(photo ? { accessibilityRole: 'imagebutton', onPress: onOpenPhoto } : {})}
        {...(isHidden ? {} : { onLongPress, accessibilityHint: 'Podržením otevřete možnosti' })}
        style={{
          backgroundColor: bg,
          borderRadius: radius.lg,
          ...(isMine ? { borderBottomRightRadius: radius.xs } : { borderBottomLeftRadius: radius.xs }),
          overflow: 'hidden',
        }}
      >
        {photo ? (
          <View style={{ width: PHOTO, maxWidth: '100%' }}>
            <Photo
              uri={photo.uri}
              aspectRatio={1}
              isPrivate={!photo.isOnDevice}
              testID={`message-photo-${key}`}
            />
          </View>
        ) : null}
        <View style={{ paddingHorizontal: spacing[3], paddingVertical: spacing[2], gap: spacing[1] }}>
          {isHidden ? (
            <Text italic color={meta}>
              {HIDDEN_TEXT}
            </Text>
          ) : null}
          {body === null ? null : <Text color={fg}>{body}</Text>}
          <Meta message={message} color={meta} />
        </View>
      </Pressable>
      {status === 'failed' ? <RetryRow onRetry={onRetry} testID={`retry-${key}`} /> : null}
      {isReported ? (
        <Text variant="footnote" tone="secondary">
          Nahlášeno
        </Text>
      ) : null}
    </View>
  );
}
