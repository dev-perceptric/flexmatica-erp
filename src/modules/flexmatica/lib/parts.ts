/** Parts of the app that most companies don't need. They stay out of the menu until a company turns them on. */
export const PARTS = [
  'warehouse_details',
  'staff',
  'time_tracking',
  'resources',
  'documents',
  'payment_links',
  'customer_portal',
  'messages',
  'phone_calls',
  'automations',
  'ai',
  'warranty',
  'eudr',
  'technical',
] as const

export type Part = (typeof PARTS)[number]
export const isPart = (value: unknown): value is Part => PARTS.includes(value as Part)
