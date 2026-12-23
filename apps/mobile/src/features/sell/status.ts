import type { AiCheckStatus, ListingStatus } from '@solecheck/contracts';
import { STATUS_LABELS } from '../../labels/catalog';
import type { BadgeTone } from '../../ui/Badge';
import {
  CircleCheckIcon,
  ClockIcon,
  EyeOffIcon,
  PackageIcon,
  PencilIcon,
  ScanSearchIcon,
  ShieldXIcon,
  UserRoundSearchIcon,
  type LucideIcon,
} from '../../ui/icons';

type Status = { status: ListingStatus; aiCheckStatus: AiCheckStatus | null; isReserved?: boolean };

/** «Kontroluje AI» and «Čeká na ruční kontrolu» are one status of the listing (design.md § 11.3). */
export function statusText({ status, aiCheckStatus, isReserved = false }: Status): string {
  if (status === 'checking' && aiCheckStatus === 'needs_review') return 'Čeká na ruční kontrolu';
  if (status === 'active' && isReserved) return 'Rezervováno';
  return STATUS_LABELS[status];
}

type Look = { icon: LucideIcon; tone: BadgeTone };

const LOOKS: Readonly<Record<ListingStatus, Look>> = {
  draft: { icon: PencilIcon, tone: 'neutral' },
  checking: { icon: ScanSearchIcon, tone: 'warning' },
  active: { icon: CircleCheckIcon, tone: 'success' },
  sold: { icon: PackageIcon, tone: 'inverse' },
  rejected: { icon: ShieldXIcon, tone: 'danger' },
  withdrawn: { icon: EyeOffIcon, tone: 'neutral' },
};

/** The icon and colour that go with `statusText`. */
export function statusLook({ status, aiCheckStatus, isReserved = false }: Status): Look {
  if (status === 'checking' && aiCheckStatus === 'needs_review') {
    return { icon: UserRoundSearchIcon, tone: 'warning' };
  }
  if (status === 'active' && isReserved) return { icon: ClockIcon, tone: 'warning' };
  return LOOKS[status];
}
