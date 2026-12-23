import { useRouter } from 'expo-router';
import { useCallback } from 'react';
import { shouldAskForPush } from './notifications';
import type { PushPromptReason } from './PushPromptSheet';

/** Opens the question about notifications after something worth waiting for has begun. */
export function usePushPrompt(): (reason: PushPromptReason) => Promise<void> {
  const router = useRouter();
  return useCallback(
    async (reason) => {
      if (await shouldAskForPush()) router.push({ pathname: '/push-prompt', params: { reason } });
    },
    [router],
  );
}
