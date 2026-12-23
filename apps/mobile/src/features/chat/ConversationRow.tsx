import type { Conversation } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { countCs, formatRecent, isPublicListing } from '@solecheck/domain';
import { Pressable, View } from 'react-native';
import { Avatar } from '../../ui/Avatar';
import { ImageIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { Thumb } from '../sell/Thumb';
import { counterpart, me } from './cache';

const MIN_HEIGHT = 72;
const THUMB = 48;
const AVATAR = 24;
const DOT = 12;
/** How far the avatar and the dot reach over the corner of the photo. */
const OVERHANG = -4;

const ROLES = { buyer: 'Kupuji', seller: 'Prodávám' } as const;

type Preview = { text: string; isPhoto: boolean };

/** The last message in one line: «Vy: Dobrý den», «Fotka», «Zpráva byla skryta». */
function previewOf(conversation: Conversation): Preview | null {
  const { lastMessage } = conversation;
  if (lastMessage === null) return null;
  if (lastMessage.isHidden) return { text: 'Zpráva byla skryta', isPhoto: false };
  const isPhoto = lastMessage.body === null;
  const isMine = lastMessage.senderId === me(conversation).id;
  return { text: `${isMine ? 'Vy: ' : ''}${lastMessage.body ?? 'Fotka'}`, isPhoto };
}

/** Why the pair cannot be bought any more; null while it can. */
function listingState({ status }: Conversation['listing']): string | null {
  if (status === 'sold') return 'Prodáno';
  return status === 'active' ? null : 'Staženo';
}

type Props = { conversation: Conversation; now: Date; onPress: () => void };

/** One conversation in M1 (design.md § 6.4). */
export function ConversationRow({ conversation, now, onPress }: Props) {
  const colors = useColors();
  const { id, listing, myRole, lastMessageAt, createdAt, unreadCount } = conversation;
  const { name } = counterpart(conversation);
  const preview = previewOf(conversation);
  const time = formatRecent(new Date(lastMessageAt ?? createdAt), now);
  const labels = [ROLES[myRole], listingState(listing)].filter((label) => label !== null).join(' · ');
  const isUnread = unreadCount > 0;
  return (
    <Pressable
      testID={`conversation-${id}`}
      accessibilityRole="button"
      accessibilityLabel={[
        name,
        isUnread ? countCs(unreadCount, 'unread') : null,
        labels,
        listing.title,
        preview?.text,
        time,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: MIN_HEIGHT,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
      })}
    >
      <View>
        <Thumb uri={listing.thumbUrl} size={THUMB} isPrivate={!isPublicListing(listing.status)} />
        <View style={{ position: 'absolute', right: OVERHANG, bottom: OVERHANG }}>
          <Avatar name={name} size={AVATAR} />
        </View>
        {isUnread ? (
          <View
            testID={`unread-${id}`}
            style={{
              position: 'absolute',
              left: OVERHANG,
              top: OVERHANG,
              width: DOT,
              height: DOT,
              borderRadius: radius.full,
              borderWidth: 1,
              borderColor: colors.text.primary,
              backgroundColor: colors.accent.solid,
            }}
          />
        ) : null}
      </View>
      <View style={{ flex: 1, gap: spacing[0.5] }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
          <View style={{ flex: 1 }}>
            <Text variant="bodyStrong" numberOfLines={1}>
              {name}
            </Text>
          </View>
          <Text variant="caption" tone="secondary">
            {time}
          </Text>
        </View>
        <Text variant="footnote" tone="secondary" numberOfLines={1}>
          {`${labels} · ${listing.title}`}
        </Text>
        {preview ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[1] }}>
            {preview.isPhoto ? (
              <ImageIcon
                size={layout.iconSize.sm}
                strokeWidth={layout.iconStroke}
                color={colors.text.secondary}
              />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text
                variant={isUnread ? 'bodyStrong' : 'callout'}
                tone={isUnread ? 'primary' : 'secondary'}
                numberOfLines={1}
              >
                {preview.text}
              </Text>
            </View>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}
