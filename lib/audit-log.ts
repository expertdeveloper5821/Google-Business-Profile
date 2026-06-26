import { Prisma } from "@prisma/client"
import { db } from "./db"

export interface AuditLogEntry {
  userId?: string | null
  businessId?: string | null
  action: string
  resourceType?: string | null
  resourceId?: string | null
  metadata?: Prisma.InputJsonValue | null
  ipAddress?: string | null
}

// INSERT-only: never UPDATE or DELETE audit_log rows.
// DB user must have INSERT + SELECT only on the audit_log table.
export async function appendAuditLog(entry: AuditLogEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      userId: entry.userId ?? null,
      businessId: entry.businessId ?? null,
      action: entry.action,
      resourceType: entry.resourceType ?? null,
      resourceId: entry.resourceId ?? null,
      metadata: entry.metadata ?? undefined,
      ipAddress: entry.ipAddress ?? null,
    },
  })
}
