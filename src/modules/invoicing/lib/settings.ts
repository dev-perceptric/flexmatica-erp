import { z } from 'zod'
import type { ModuleConfigService } from '@open-mercato/core/modules/configs/lib/module-config-service'
import type { InvoiceSettings } from '../types'
import type { Resolver, Scope } from './details'

const text = (max: number) => z.string().trim().max(max)

export const settingsSchema = z.object({
  businessName: text(200),
  address: text(500),
  taxId: text(100),
  paymentTermsDays: z.number().int().min(0).max(365),
  paymentInstructions: text(2000),
})

const DEFAULTS: InvoiceSettings = { businessName: '', address: '', taxId: '', paymentTermsDays: 30, paymentInstructions: '' }

// The settings service keeps one value per tenant, so each company gets its own name.
const nameOf = (scope: Scope) => `document:${scope.organizationId}`
const serviceOf = (ctx: Resolver) => ctx.resolve<ModuleConfigService>('moduleConfigService')

export async function readSettings(ctx: Resolver, scope: Scope): Promise<InvoiceSettings> {
  const saved = await serviceOf(ctx).getValue<Partial<InvoiceSettings>>('invoicing', nameOf(scope), { scope })
  return { ...DEFAULTS, ...saved }
}

export async function saveSettings(ctx: Resolver, scope: Scope, settings: InvoiceSettings): Promise<void> {
  const saved = await serviceOf(ctx).setValue('invoicing', nameOf(scope), settings, scope)
  if (!saved) throw new Error('[internal] invoice settings were not saved')
}
