import { z } from 'zod'
import { defineDocumentCommand } from '../../../lib/documentCommands'
import { rulesSchema, type RulesInput } from '../data/validators'
import { LOCK } from '../lib/requests'
import { loadRules, saveRules } from '../lib/rules'
import type { Rules } from '../types'

defineDocumentCommand<RulesInput & { id: string }, Rules>({
  id: 'approvals.rules.save',
  label: { key: 'approvals.audit.rules', fallback: 'Change approval rules' },
  resourceKind: 'approvals.rules',
  schema: rulesSchema.extend({ id: z.uuid() }),
  lock: LOCK,
  load: (kit) => loadRules(kit),
  idOf: (input) => input.id,
  mayBeMissing: true,
  run: async (input, kit) => {
    await saveRules(kit, input)
    return kit.scope.organizationId
  },
  restore: (kit, _id, before) => saveRules(kit, before),
})
