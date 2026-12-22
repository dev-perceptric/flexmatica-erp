import type { z } from 'zod'
import { defineDocumentCommand } from '../../../lib/documentCommands'
import { PurchasingCostEntry } from '../data/entities'
import { costSetSchema } from '../data/validators'
import { loadCost, recalculate, stockOnHand, type CostSnapshot } from '../lib/costs'
import { productsOf } from '../lib/orders'
import { LOCK } from '../lib/shared'

defineDocumentCommand<z.infer<typeof costSetSchema>, CostSnapshot>({
  id: 'purchasing.costs.set',
  label: { key: 'purchasing.audit.costSet', fallback: 'Set product cost' },
  resourceKind: 'purchasing.cost',
  schema: costSetSchema,
  lock: LOCK,
  load: loadCost,
  idOf: (input) => input.variantId,
  mayBeMissing: true,
  run: async ({ variantId, unitCost }, kit) => {
    await productsOf(kit, [variantId])
    kit.em.persist(kit.em.create(PurchasingCostEntry, {
      ...kit.scope,
      variantId,
      kind: 'set',
      quantity: '0',
      unitCost,
      stockBefore: (await stockOnHand(kit.em, kit.scope, [variantId])).get(variantId) ?? '0',
      averageAfter: unitCost,
      createdBy: kit.userId,
      createdAt: new Date(),
    }))
    return variantId
  },
  restore: async (kit, variantId, _before, now) => {
    if (now) await kit.em.nativeDelete(PurchasingCostEntry, { id: now.id, ...kit.scope, kind: 'set' })
    await recalculate(kit, [variantId])
  },
})
