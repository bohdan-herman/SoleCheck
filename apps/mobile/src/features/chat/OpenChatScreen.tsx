import { spacing } from '@solecheck/design/tokens';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { openConversation } from '../../api/chat';
import { ApiError } from '../../api/client';
import { useSession } from '../../auth/session';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { EyeOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { TitledScreen } from '../../ui/TitledScreen';
import { visitorKey } from '../listing-detail/useListing';
import { conversationKey } from './cache';

/**
 * «Napsat prodejci»: finds or creates the conversation about a listing and
 * gives way to it. A screen of its own, because the way here may lead through
 * signing in (design.md § 3.3). Asking twice opens the same conversation.
 */
export function OpenChatScreen({ listingId }: { listingId: string }) {
  const router = useRouter();
  const client = useQueryClient();
  const { state, withToken } = useSession();
  const visitor = visitorKey(state);
  const { data, error, refetch } = useQuery({
    queryKey: ['open-conversation', visitor, listingId],
    queryFn: () => withToken((token) => openConversation(token, listingId)),
    enabled: state.status === 'signedIn',
  });

  useEffect(() => {
    if (!data) return;
    client.setQueryData(conversationKey(data.id, visitor), data);
    router.replace({ pathname: '/chat/[conversationId]', params: { conversationId: data.id } });
  }, [client, data, router, visitor]);

  const isGone = error instanceof ApiError && error.status === 404;
  const content = () => {
    if (isGone) return <EmptyState icon={EyeOffIcon} title="Inzerát není dostupný" />;
    if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
    return (
      <Skeleton testID="open-chat-loading">
        <SkeletonBlock height={spacing[16]} rounded="lg" />
      </Skeleton>
    );
  };
  return (
    <TitledScreen title="Nová zpráva" testID="open-chat">
      {content()}
    </TitledScreen>
  );
}
