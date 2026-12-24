import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import type { PictureName } from '../../../../components/pictures/names'
import type { SetupStep } from '../../types'

export type StepText = {
  /** For the list of steps. */
  name: string
  title: string
  text: string
  /** What the step is good for, under the picture. */
  note: string
  picture: PictureName
}

export const stepTexts = (t: TranslateFn): Record<SetupStep, StepText> => ({
  company: {
    name: t('flexmatica.guide.company.name', 'Company details'),
    title: t('flexmatica.guide.company.title', 'Company details'),
    text: t('flexmatica.guide.company.text', 'You can change all of this later in Settings.'),
    note: t('flexmatica.guide.company.note', 'This is printed on your quotes, invoices and purchase orders.'),
    picture: 'papers',
  },
  place: {
    name: t('flexmatica.guide.place.name', 'Warehouse'),
    title: t('flexmatica.guide.place.title', 'Set up your warehouse'),
    text: t('flexmatica.guide.place.text', 'A warehouse can be a store, a stockroom or a garage. Skip this step if you only sell services.'),
    note: t('flexmatica.guide.place.note', 'Inventory is tracked by location. One location is enough to start, and you can add more later.'),
    picture: 'shelves',
  },
  product: {
    name: t('flexmatica.guide.product.name', 'Products'),
    title: t('flexmatica.guide.product.title', 'Add your first product'),
    text: t('flexmatica.guide.product.text', 'Start with one product. You can add images, variants and price lists later.'),
    note: t('flexmatica.guide.product.note', 'Orders, shipments and goods receipts update inventory automatically.'),
    picture: 'carton',
  },
  customer: {
    name: t('flexmatica.guide.customer.name', 'Customers'),
    title: t('flexmatica.guide.customer.title', 'Add your first customer'),
    text: t('flexmatica.guide.customer.text', 'A company or an individual. Only the name is required.'),
    note: t('flexmatica.guide.customer.note', 'Quotes, orders and invoices are linked to the customer record.'),
    picture: 'people',
  },
  team: {
    name: t('flexmatica.guide.team.name', 'Users'),
    title: t('flexmatica.guide.team.title', 'Add a user'),
    text: t('flexmatica.guide.team.text', 'Skip this step if you are the only user.'),
    note: t('flexmatica.guide.team.note', 'Individual accounts keep your audit log accurate.'),
    picture: 'badges',
  },
  sale: {
    name: t('flexmatica.guide.sale.name', 'First sales order'),
    title: t('flexmatica.guide.sale.title', 'Process your first sales order'),
    text: t('flexmatica.guide.sale.text', 'Sales order, shipment, invoice and payment. Every sale follows this order-to-cash process.'),
    note: t('flexmatica.guide.sale.note', 'This creates a real sales order and uses an invoice number. Enter an actual sale, or skip this step for now.'),
    picture: 'clipboard',
  },
})
