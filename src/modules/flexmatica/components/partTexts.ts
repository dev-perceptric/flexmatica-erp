import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import type { Part } from '../lib/parts'

/** What each extra feature is called, and who needs it. */
export const partTexts = (t: TranslateFn): Record<Part, { name: string; hint: string }> => ({
  warehouse_details: { name: t('flexmatica.parts.warehouse', 'Warehouse management'), hint: t('flexmatica.parts.warehouseHint', 'Zones, lot tracking with expiration dates, reservations and putaway.') },
  staff: { name: t('flexmatica.parts.staff', 'Human resources'), hint: t('flexmatica.parts.staffHint', 'Teams, work schedules and leave requests.') },
  time_tracking: { name: t('flexmatica.parts.time', 'Project and time tracking'), hint: t('flexmatica.parts.timeHint', 'Projects, tasks, timesheets and a support inbox.') },
  resources: { name: t('flexmatica.parts.resources', 'Resource planning'), hint: t('flexmatica.parts.resourcesHint', 'Scheduling of rooms, vehicles and equipment.') },
  documents: { name: t('flexmatica.parts.documents', 'Document management'), hint: t('flexmatica.parts.documentsHint', 'Document templates and file attachments.') },
  payment_links: { name: t('flexmatica.parts.payLinks', 'Payment links'), hint: t('flexmatica.parts.payLinksHint', 'Hosted payment pages for customers. Requires a payment provider.') },
  customer_portal: { name: t('flexmatica.parts.portal', 'Customer portal'), hint: t('flexmatica.parts.portalHint', 'Customer accounts for online access to their orders.') },
  messages: { name: t('flexmatica.parts.messages', 'Messages'), hint: t('flexmatica.parts.messagesHint', 'Internal messaging and shared mailboxes.') },
  phone_calls: { name: t('flexmatica.parts.calls', 'Phone calls'), hint: t('flexmatica.parts.callsHint', 'Call log for customer calls. Requires a telephony provider.') },
  automations: { name: t('flexmatica.parts.automations', 'Workflow automation'), hint: t('flexmatica.parts.automationsHint', 'Automated workflows and business rules.') },
  ai: { name: t('flexmatica.parts.ai', 'AI assistant'), hint: t('flexmatica.parts.aiHint', 'Ask questions about your data and get suggestions from emails. It needs an AI provider.') },
  warranty: { name: t('flexmatica.parts.warranty', 'Warranty claims'), hint: t('flexmatica.parts.warrantyHint', 'Customer warranty claims and vendor coverage.') },
  eudr: { name: t('flexmatica.parts.eudr', 'EUDR compliance'), hint: t('flexmatica.parts.eudrHint', 'Due diligence statements under the EU Deforestation Regulation, for goods such as coffee, cocoa and wood.') },
  technical: { name: t('flexmatica.parts.technical', 'System administration'), hint: t('flexmatica.parts.technicalHint', 'System status, search indexing, scheduled jobs and developer settings.') },
})
