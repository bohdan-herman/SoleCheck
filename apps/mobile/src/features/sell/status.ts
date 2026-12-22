import type { AiCheckStatus, ListingStatus } from '@solecheck/contracts';
import { STATUS_LABELS } from '../../labels/catalog';

/** «Kontroluje AI» and «Čeká na ruční kontrolu» are one status of the listing (design.md § 11.3). */
export function statusText({
  status,
  aiCheckStatus,
  isReserved = false,
}: {
  status: ListingStatus;
  aiCheckStatus: AiCheckStatus | null;
  isReserved?: boolean;
}): string {
  if (status === 'checking' && aiCheckStatus === 'needs_review') return 'Čeká na ruční kontrolu';
  if (status === 'active' && isReserved) return 'Rezervováno';
  return STATUS_LABELS[status];
}
