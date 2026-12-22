import type { Kit } from '../../../lib/documentCommands'
import { iso } from '../../../lib/lists'
import { ApprovalRules } from '../data/entities'
import type { Rules } from '../types'

export async function loadRules({ em, scope }: Pick<Kit, 'em' | 'scope'>): Promise<Rules | null> {
  const row = await em.findOne(ApprovalRules, { id: scope.organizationId, tenantId: scope.tenantId })
  return row && { id: row.id, salesLimit: row.salesLimit ?? null, purchaseLimit: row.purchaseLimit ?? null, allowOwn: row.allowOwn, updatedAt: iso(row.updatedAt) }
}

export async function saveRules({ em, scope }: Kit, rules: Pick<Rules, 'salesLimit' | 'purchaseLimit' | 'allowOwn'> | null): Promise<void> {
  const saved = await em.findOne(ApprovalRules, { id: scope.organizationId, tenantId: scope.tenantId })
  if (!rules) {
    if (saved) em.remove(saved)
    return
  }
  const values = { salesLimit: rules.salesLimit, purchaseLimit: rules.purchaseLimit, allowOwn: rules.allowOwn, updatedAt: new Date() }
  if (saved) em.assign(saved, values)
  else em.persist(em.create(ApprovalRules, { id: scope.organizationId, ...scope, ...values }))
}
