import type { Conversation } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { setStringAsync } from 'expo-clipboard';
import { useFocusEffect, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorNotice } from '../../api/error-notice';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useOnline } from '../../net/online';
import { useDisconnectedFor } from '../../realtime/status';
import { useOutbox } from '../../state/outbox';
import { useActionMenu, type MenuItem } from '../../ui/ActionMenu';
import { Avatar } from '../../ui/Avatar';
import { Banner } from '../../ui/Banner';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { ChevronLeftIcon, EllipsisIcon, EyeOffIcon, MessageCircleIcon, WifiOffIcon } from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { Bubble } from './Bubble';
import { counterpart, me } from './cache';
import { Composer } from './Composer';
import { feedOf, type ChatMessage } from './feed';
import { PairCard } from './PairCard';
import { useConversation, useMarkRead, useMessages, useSending } from './useChat';

const AVATAR = 32;
/** A shorter gap in the connection is not worth a notice. */
const NOTICE_AFTER_MS = 3_000;
/** This far from the newest message the card of the pair shrinks, and grows back near it. */
const COLLAPSE_AT = 120;
const EXPAND_AT = 40;
const SKELETONS = [
  { width: '60%', side: 'flex-start' },
  { width: '45%', side: 'flex-end' },
  { width: '70%', side: 'flex-start' },
  { width: '35%', side: 'flex-end' },
] as const;

function Header({ name, onMenu }: { name: string | null; onMenu: (() => void) | undefined }) {
  const router = useRouter();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[2],
        paddingHorizontal: spacing[2],
        paddingBottom: spacing[2],
      }}
    >
      <IconButton
        testID="chat-back"
        icon={ChevronLeftIcon}
        label="Zpět"
        onPress={() => {
          if (router.canGoBack()) router.back();
          else router.dismissTo('/messages');
        }}
      />
      {name === null ? null : <Avatar name={name} size={AVATAR} />}
      <View style={{ flex: 1 }}>
        {name === null ? null : (
          <Text variant="title3" accessibilityRole="header" numberOfLines={1}>
            {name}
          </Text>
        )}
      </View>
      {onMenu ? (
        <IconButton testID="chat-menu" icon={EllipsisIcon} label="Možnosti konverzace" onPress={onMenu} />
      ) : null}
    </View>
  );
}

function Loading() {
  return (
    <Skeleton testID="chat-loading">
      <View style={{ gap: spacing[3], padding: layout.gutter }}>
        {SKELETONS.map(({ width, side }) => (
          <View key={width} style={{ width, alignSelf: side }}>
            <SkeletonBlock height={44} rounded="lg" />
          </View>
        ))}
      </View>
    </Skeleton>
  );
}

function ConnectionNotice() {
  const online = useOnline();
  const isLate = useDisconnectedFor(NOTICE_AFTER_MS);
  if (!online || !isLate) return null;
  return (
    <View style={{ paddingHorizontal: layout.gutter, paddingTop: spacing[2] }}>
      <Banner testID="chat-connecting" tone="warning" text="Připojování…" />
    </View>
  );
}

function DayHeading({ label }: { label: string }) {
  return (
    <Text variant="caption" tone="secondary" align="center" accessibilityRole="header">
      {label}
    </Text>
  );
}

type FeedProps = { conversation: Conversation; onScroll: (offset: number) => void };

function Feed({ conversation, onScroll }: FeedProps) {
  const router = useRouter();
  const toast = useToast();
  const { menu, openMenu } = useActionMenu();
  const { query, messages } = useMessages(conversation.id);
  useRefreshErrorToast(query);
  const outbox = useOutbox((state) => state.messages);
  const { send, retry } = useSending(conversation);
  const markRead = useMarkRead(conversation, messages);
  // While somebody is looking: on opening, and with every new message.
  useFocusEffect(markRead);

  const myId = me(conversation).id;
  const outgoing = outbox.filter((item) => item.conversationId === conversation.id && item.senderId === myId);
  const feed = feedOf(messages, outgoing, myId, new Date());
  const other = counterpart(conversation).name;

  const openActions = (message: ChatMessage) => {
    const { body } = message;
    const items: MenuItem[] = [];
    if (body !== null) {
      items.push({
        label: 'Kopírovat',
        onPress: () => {
          setStringAsync(body).catch((error: unknown) => {
            toast(errorNotice(error).text);
          });
        },
      });
    }
    const { sent } = message;
    if (sent && !message.isMine && !message.isHidden && !message.isReported) {
      items.push({
        label: 'Nahlásit zprávu',
        danger: true,
        onPress: () => {
          router.push({
            pathname: '/chat/report',
            params: { conversationId: conversation.id, messageId: sent.id },
          });
        },
      });
    }
    if (items.length > 0) openMenu({ title: 'Zpráva', items });
  };

  const content = () => {
    if (query.data === undefined && feed.length === 0) {
      if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
      return <Loading />;
    }
    if (feed.length === 0) {
      return (
        <EmptyState
          testID="chat-empty"
          icon={MessageCircleIcon}
          title="Zatím žádné zprávy"
          text="Zeptejte se na stav, další fotky nebo předání."
        />
      );
    }
    return (
      <FlatList
        testID="chat-feed"
        inverted
        data={feed}
        keyExtractor={({ key }) => key}
        // What is being read stays in place when something new comes below it.
        maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: COLLAPSE_AT }}
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        keyboardShouldPersistTaps="handled"
        onScroll={({ nativeEvent }) => {
          onScroll(nativeEvent.contentOffset.y);
        }}
        scrollEventThrottle={64}
        contentContainerStyle={{ padding: layout.gutter, gap: spacing[2] }}
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError)
            void query.fetchNextPage();
        }}
        ListFooterComponent={
          query.isFetchNextPageError ? (
            <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
          ) : undefined
        }
        renderItem={({ item }) => {
          if (item.kind === 'day') return <DayHeading label={item.label} />;
          const { message } = item;
          return (
            <Bubble
              message={message}
              author={message.isMine ? 'Vy' : other}
              onRetry={() => {
                if (message.outgoing) retry(message.outgoing);
              }}
              onOpenPhoto={() => {
                if (!message.sent) return;
                router.push({
                  pathname: '/chat/photo',
                  params: { conversationId: conversation.id, messageId: message.sent.id },
                });
              }}
              onLongPress={() => {
                openActions(message);
              }}
            />
          );
        }}
      />
    );
  };

  return (
    <>
      <View style={{ flex: 1 }}>{content()}</View>
      <Composer conversationId={conversation.id} onSend={send} />
      {menu}
    </>
  );
}

/** M2 Chat (design.md § 6.4). */
export function ChatScreen({ conversationId }: { conversationId: string }) {
  const colors = useColors();
  const router = useRouter();
  const online = useOnline();
  const { menu, openMenu } = useActionMenu();
  const { query, unavailable } = useConversation(conversationId);
  const [collapsed, setCollapsed] = useState(false);
  const conversation = unavailable ? undefined : query.data;

  const openListing = () => {
    if (!conversation) return;
    router.push({ pathname: '/listing/[id]', params: { id: conversation.listing.id } });
  };

  const content = () => {
    if (unavailable) {
      return (
        <EmptyState
          testID="chat-unavailable"
          icon={EyeOffIcon}
          title="Tato položka už neexistuje"
          action={{
            label: 'Zpět',
            onPress: () => {
              router.dismissTo('/messages');
            },
          }}
        />
      );
    }
    if (conversation) {
      return (
        <>
          <PairCard conversation={conversation} collapsed={collapsed} onOpen={openListing} />
          <ConnectionNotice />
          <Feed
            conversation={conversation}
            onScroll={(offset) => {
              setCollapsed((current) => offset > (current ? EXPAND_AT : COLLAPSE_AT));
            }}
          />
        </>
      );
    }
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title="Konverzace se načte, až budete online." />;
    return <Loading />;
  };

  return (
    <SafeAreaView
      testID="chat-screen"
      edges={['top', 'bottom']}
      style={{ flex: 1, backgroundColor: colors.bg.canvas }}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <OfflineBanner />
        <Header
          name={conversation ? counterpart(conversation).name : null}
          onMenu={
            conversation
              ? () => {
                  openMenu({
                    title: counterpart(conversation).name,
                    items: [{ label: 'Zobrazit inzerát', onPress: openListing }],
                  });
                }
              : undefined
          }
        />
        {content()}
      </KeyboardAvoidingView>
      {menu}
    </SafeAreaView>
  );
}
