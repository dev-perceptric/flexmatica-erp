import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import type { Part } from '../lib/parts'

/** What each extra feature is called, and who needs it. */
export const partTexts = (t: TranslateFn): Record<Part, { name: string; hint: string }> => ({
  warehouse_details: { name: t('flexmatica.parts.warehouse', 'Warehouse details'), hint: t('flexmatica.parts.warehouseHint', 'Zones, batches with expiry dates, reserved stock, and lists of what to put away.') },
  staff: { name: t('flexmatica.parts.staff', 'Employees and leave'), hint: t('flexmatica.parts.staffHint', 'Teams, working hours and requests for time off.') },
  time_tracking: { name: t('flexmatica.parts.time', 'Projects and time'), hint: t('flexmatica.parts.timeHint', 'Projects, tasks, timesheets and a support inbox.') },
  resources: { name: t('flexmatica.parts.resources', 'Resource planning'), hint: t('flexmatica.parts.resourcesHint', 'Rooms, vehicles and equipment, and when they are free.') },
  documents: { name: t('flexmatica.parts.documents', 'Documents and files'), hint: t('flexmatica.parts.documentsHint', 'Document templates, and every file people attached to a record.') },
  payment_links: { name: t('flexmatica.parts.payLinks', 'Payment links'), hint: t('flexmatica.parts.payLinksHint', 'Pages where customers pay you online. They need a payment provider.') },
  customer_portal: { name: t('flexmatica.parts.portal', 'Customer portal'), hint: t('flexmatica.parts.portalHint', 'Accounts for your customers, so they can sign in and see their own orders.') },
  messages: { name: t('flexmatica.parts.messages', 'Messages'), hint: t('flexmatica.parts.messagesHint', 'Messages between people in your company, and shared mailboxes.') },
  phone_calls: { name: t('flexmatica.parts.calls', 'Phone calls'), hint: t('flexmatica.parts.callsHint', 'A list of calls with customers. It needs a phone provider.') },
  automations: { name: t('flexmatica.parts.automations', 'Automations'), hint: t('flexmatica.parts.automationsHint', 'Steps that run by themselves, and rules that check records.') },
  ai: { name: t('flexmatica.parts.ai', 'AI assistant'), hint: t('flexmatica.parts.aiHint', 'Ask questions about your data and get suggestions from emails. It needs an AI provider.') },
  warranty: { name: t('flexmatica.parts.warranty', 'Warranty claims'), hint: t('flexmatica.parts.warrantyHint', 'Claims from customers, and what your suppliers cover.') },
  eudr: { name: t('flexmatica.parts.eudr', 'EU deforestation rules'), hint: t('flexmatica.parts.eudrHint', 'Statements the EU asks for on goods like coffee, cocoa and wood.') },
  technical: { name: t('flexmatica.parts.technical', 'Technical settings'), hint: t('flexmatica.parts.technicalHint', 'System status, search, scheduled jobs and other settings for developers.') },
})
