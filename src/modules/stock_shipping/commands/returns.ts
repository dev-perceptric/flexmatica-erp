import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { extractUndoPayload } from '@open-mercato/shared/lib/commands/undo'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import type { z } from 'zod'
import { personOf, resolverOf, scopeOf } from '../../../lib/commandScope'
import type { CheckedLine } from '../data/entities'
import { checkSchema, reopenSchema } from '../data/validators'
import { checkReturn, reopenReturn } from '../lib/returns'

type Result = { returnId: string; orderId: string; lines: CheckedLine[] }

const actorOf = (ctx: CommandRuntimeContext, organizationId?: string | null) => ({ scope: scopeOf(ctx, organizationId ?? undefined), userId: personOf(ctx.auth) })

async function logFor(label: { key: string; fallback: string }, result: Result, ctx: CommandRuntimeContext) {
  const { translate } = await resolveTranslations()
  return {
    actionLabel: translate(label.key, label.fallback),
    resourceKind: 'sales.return',
    resourceId: result.returnId,
    parentResourceKind: 'sales.order',
    parentResourceId: result.orderId,
    ...scopeOf(ctx),
    payload: { undo: { returnId: result.returnId, lines: result.lines } },
  }
}

const toResult = (check: { returnId: string; orderId: string; lines: CheckedLine[] }): Result => ({ returnId: check.returnId, orderId: check.orderId, lines: check.lines })

const checkCommand: CommandHandler<z.infer<typeof checkSchema>, Result> = {
  id: 'stock_shipping.returns.check',
  execute: async (input, ctx) => toResult(await checkReturn(resolverOf(ctx), checkSchema.parse(input), actorOf(ctx))),
  buildLog: ({ result, ctx }) => logFor({ key: 'stock_shipping.audit.check', fallback: 'Check returned goods' }, result, ctx),
  async undo({ logEntry, ctx }) {
    const saved = extractUndoPayload<{ returnId: string }>(logEntry)
    if (saved) await reopenReturn(resolverOf(ctx), saved.returnId, actorOf(ctx, logEntry.organizationId))
  },
}

const reopenCommand: CommandHandler<z.infer<typeof reopenSchema>, Result> = {
  id: 'stock_shipping.returns.reopen',
  execute: async (input, ctx) => toResult(await reopenReturn(resolverOf(ctx), reopenSchema.parse(input).returnId, actorOf(ctx))),
  buildLog: ({ result, ctx }) => logFor({ key: 'stock_shipping.audit.reopen', fallback: 'Reopen the check of returned goods' }, result, ctx),
  async undo({ logEntry, ctx }) {
    const saved = extractUndoPayload<{ returnId: string; lines: CheckedLine[] }>(logEntry)
    if (saved) await checkReturn(resolverOf(ctx), saved, actorOf(ctx, logEntry.organizationId))
  },
}

registerCommand(checkCommand)
registerCommand(reopenCommand)
