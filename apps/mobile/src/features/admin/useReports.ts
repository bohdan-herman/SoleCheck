import type { AdminReportItem, ReportStatus, ResolveReportInput } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { fetchReport, fetchReports, resolveReport } from '../../api/admin';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import { useSession } from '../../auth/session';
import { useToast } from '../../ui/Toast';
import { visitorKey } from '../listing-detail/useListing';

const REPORTS = 'reports';
const ALREADY_RESOLVED = 'Toto hlášení už vyřídil jiný administrátor.';

export type ReportTab = 'open' | 'closed';

const STATUSES: Readonly<Record<ReportTab, readonly ReportStatus[]>> = {
  open: ['open'],
  closed: ['resolved', 'message_hidden'],
};

/** The queue of open reports, or the closed ones from the newest. */
export function useReports(tab: ReportTab) {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [REPORTS, visitorKey(state), tab],
    queryFn: ({ pageParam }) => withToken((token) => fetchReports(token, STATUSES[tab], pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const reports: AdminReportItem[] = (query.data?.pages ?? []).flatMap((page) => page.items);
  return { query, reports };
}

export function useReport(reportId: string) {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: ['report', visitorKey(state), reportId],
    queryFn: () => withToken((token) => fetchReport(token, reportId)),
  });
}

/** Closes a report and goes back to the queue. */
export function useResolution(reportId: string) {
  const { withToken } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function backToQueue() {
    for (const key of ['report', 'badges']) void client.invalidateQueries({ queryKey: [key] });
    await client.invalidateQueries({ queryKey: [REPORTS], refetchType: 'all' });
    router.dismissTo('/admin/reports');
  }

  async function resolve(action: ResolveReportInput['action']): Promise<void> {
    setBusy(true);
    try {
      await withToken((token) => resolveReport(token, reportId, { action }));
      toast(action === 'hide_message' ? 'Zpráva je skrytá.' : 'Hlášení je vyřízené.');
      await backToQueue();
    } catch (error) {
      const isResolved = error instanceof ApiError && error.code === 'invalid_state';
      toast(isResolved ? ALREADY_RESOLVED : errorNotice(error).text);
      if (isResolved) await backToQueue();
    } finally {
      setBusy(false);
    }
  }

  return { busy, resolve };
}
