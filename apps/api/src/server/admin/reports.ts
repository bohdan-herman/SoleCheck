import type {
  AdminReportItem,
  AdminReportsPage,
  AdminReportsQuery,
  Message,
  MessageReport,
  PublicUser,
  ReportStatus,
  ResolveReportInput,
} from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma, type Message as MessageRow } from '../../generated/prisma/client.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from '../catalog/cursor.ts';
import { getPublicProfiles } from '../catalog/public-profile.ts';
import { toMessage } from '../chat/message.ts';
import { reportContextOf } from '../chat/report-context.ts';
import { toReport } from '../chat/reports.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import { writeAudit } from './audit.ts';

/**
 * Reports of messages (architecture.md § 11.2). Routes let only admins in.
 * An admin does not see reports of their own messages: a sender never learns
 * of a report (D2-13), and nobody decides about themselves.
 */
type AdminContext = { adminId: string; publicApiUrl: string };

const INCLUDE = {
  message: { include: { conversation: { select: { listingId: true } } } },
} as const satisfies Prisma.MessageReportInclude;
type ReportWithMessage = Prisma.MessageReportGetPayload<{ include: typeof INCLUDE }>;

/** `reportedByMe` is about the recipient, which here is somebody else. */
function forAdmin(row: MessageRow, { adminId, publicApiUrl }: AdminContext): Message {
  return { ...toMessage(row, adminId, publicApiUrl), reportedByMe: false };
}

function profileOf(profiles: ReadonlyMap<string, PublicUser>, userId: string): PublicUser {
  const profile = profiles.get(userId);
  if (!profile) throw new Error('a participant has no profile');
  return profile;
}

async function toItems(
  tx: Tx,
  ctx: AdminContext,
  rows: readonly ReportWithMessage[],
): Promise<AdminReportItem[]> {
  const context = await reportContextOf(
    tx,
    rows.map(({ messageId }) => messageId),
  );
  const profiles = await getPublicProfiles(
    tx,
    rows.flatMap(({ reporterId, message }) => [reporterId, message.senderId]),
  );
  return rows.map(({ message, ...report }) => ({
    report: toReport(report),
    message: forAdmin(message, ctx),
    context: (context.get(message.id) ?? []).map((row) => forAdmin(row, ctx)),
    reporter: profileOf(profiles, report.reporterId),
    sender: profileOf(profiles, message.senderId),
    listingId: message.conversation.listingId,
  }));
}

/** Microseconds matter, as in every keyset of ours. */
const Timestamp = z.string().regex(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const Position = z.object({ key: Timestamp.pipe(z.iso.datetime()), id: z.uuid() });

/**
 * Written out, not sent as parameters: only so can the planner prove that a
 * query fits one of the two partial indexes.
 */
const LITERALS: Readonly<Record<ReportStatus, Prisma.Sql>> = {
  open: Prisma.sql`'open'`,
  resolved: Prisma.sql`'resolved'`,
  message_hidden: Prisma.sql`'message_hidden'`,
};

/** Open ones as a queue, the longest waiting first; closed ones, or all of them, from the newest. */
export function buildReportKeys(
  { status, limit }: AdminReportsQuery,
  adminId: string,
  at: z.output<typeof Position> | null,
): Prisma.Sql {
  const isQueue = status?.length === 1 && status[0] === 'open';
  const direction = isQueue ? Prisma.sql`asc` : Prisma.sql`desc`;
  const beyond = isQueue ? Prisma.sql`>` : Prisma.sql`<`;
  const ofStatus = status?.length
    ? Prisma.sql`and r.status in (${Prisma.join(status.map((one) => LITERALS[one]))})`
    : Prisma.empty;
  const after = at
    ? Prisma.sql`and (r.created_at, r.id) ${beyond} (${at.key}::timestamptz, ${at.id}::uuid)`
    : Prisma.empty;
  return Prisma.sql`
    select r.id, to_char(r.created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as key
    from public.message_reports r join public.messages m on m.id = r.message_id
    where m.sender_id <> ${adminId}::uuid ${ofStatus} ${after}
    order by r.created_at ${direction}, r.id ${direction}
    limit ${limit + 1}`;
}

/** `GET /admin/reports`. */
export async function listReports(
  tx: Tx,
  ctx: AdminContext,
  query: AdminReportsQuery,
): Promise<AdminReportsPage> {
  const fingerprint = await queryFingerprint(query);
  const at = query.cursor === undefined ? null : decodeCursor(query.cursor, fingerprint, Position);
  const keys = z.array(Position).parse(await tx.$queryRaw(buildReportKeys(query, ctx.adminId, at)));
  const page = keys.slice(0, query.limit);
  const last = page.at(-1);
  const rows = await tx.messageReport.findMany({
    where: { id: { in: page.map(({ id }) => id) } },
    include: INCLUDE,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const ordered = page.map(({ id }) => byId.get(id)).filter((row) => row !== undefined);
  return {
    items: await toItems(tx, ctx, ordered),
    nextCursor: last && keys.length > query.limit ? encodeCursor(fingerprint, last) : null,
  };
}

async function findReport(tx: Tx, { adminId }: AdminContext, reportId: string): Promise<ReportWithMessage> {
  const row = await tx.messageReport.findFirst({
    where: { id: reportId, message: { senderId: { not: adminId } } },
    include: INCLUDE,
  });
  if (!row) throw new ApiError(404, 'not_found');
  return row;
}

/** `GET /admin/reports/{id}`, also of one that is closed. */
export async function getReport(tx: Tx, ctx: AdminContext, reportId: string): Promise<AdminReportItem> {
  const [item] = await toItems(tx, ctx, [await findReport(tx, ctx, reportId)]);
  if (!item) throw new ApiError(404, 'not_found');
  return item;
}

export type ResolvedReport = {
  report: MessageReport;
  /** The message that has just disappeared; null when nothing has. */
  hidden: { conversationId: string; messageId: string } | null;
};

const STATUS_OF = { resolve: 'resolved', hide_message: 'message_hidden' } as const;

/**
 * `POST /admin/reports/{id}/resolve`. The first decision counts. The same one
 * sent again by the same admin (a lost answer) returns what it has done;
 * another one is 409.
 */
export async function resolveReport(
  tx: Tx,
  ctx: AdminContext,
  reportId: string,
  { action }: ResolveReportInput,
): Promise<ResolvedReport> {
  const { message } = await findReport(tx, ctx, reportId);
  const status = STATUS_OF[action];
  const now = new Date();
  const { count } = await tx.messageReport.updateMany({
    where: { id: reportId, status: 'open' },
    data: { status, resolvedBy: ctx.adminId, resolvedAt: now },
  });
  const report = await tx.messageReport.findUniqueOrThrow({ where: { id: reportId } });
  if (count === 0) {
    const isRepeated = report.status === status && report.resolvedBy === ctx.adminId;
    if (!isRepeated) {
      throw new ApiError(409, 'invalid_state', 'Toto hlášení už vyřídil jiný administrátor');
    }
    return { report: toReport(report), hidden: null };
  }
  const isHiding = action === 'hide_message';
  if (isHiding) await tx.message.update({ where: { id: message.id }, data: { hiddenAt: now } });
  await writeAudit(tx, {
    actorId: ctx.adminId,
    action: 'report.resolve',
    targetType: 'message_report',
    targetId: reportId,
    // Not the text, not the note: ids are enough to find them.
    data: { action, messageId: message.id, reason: report.reason },
  });
  return {
    report: toReport(report),
    hidden: isHiding ? { conversationId: message.conversationId, messageId: message.id } : null,
  };
}
