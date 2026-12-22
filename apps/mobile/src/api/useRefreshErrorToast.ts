import { useEffect } from 'react';
import { useToast } from '../ui/Toast';
import { errorNotice } from './error-notice';

/** Data already on screen stays when its refresh fails; a toast says so (design.md § 5). */
export function useRefreshErrorToast(query: {
  isRefetchError: boolean;
  error: unknown;
  errorUpdatedAt: number;
}): void {
  const toast = useToast();
  const { isRefetchError, error, errorUpdatedAt } = query;
  useEffect(() => {
    if (isRefetchError) toast(errorNotice(error).text);
    // `errorUpdatedAt` tells a second failure from the first.
  }, [isRefetchError, error, errorUpdatedAt, toast]);
}
