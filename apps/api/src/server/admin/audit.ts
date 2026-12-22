import type { Prisma } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';

export type AuditEntry = {
  actorId: string;
  /** `<subject>.<verb>`, e.g. `ai_check.review` (architecture.md § 5.17). */
  action: string;
  targetType: string;
  targetId: string;
  /** Ids, numbers and codes; never names, texts or other personal data. */
  data?: Prisma.InputJsonObject;
};

/**
 * Appends to the audit log, in the transaction of what it records. createMany
 * because a plain create reads the row back, which RLS allows only to admins.
 */
export async function writeAudit(tx: Tx, entry: AuditEntry): Promise<void> {
  await tx.auditLog.createMany({ data: [entry] });
}
