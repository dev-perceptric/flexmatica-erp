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
    name: t('flexmatica.guide.company.name', 'Your company'),
    title: t('flexmatica.guide.company.title', 'Tell us about your company'),
    text: t('flexmatica.guide.company.text', 'You can change all of this later in Settings.'),
    note: t('flexmatica.guide.company.note', 'This is printed on your quotes, invoices and purchase orders.'),
    picture: 'papers',
  },
  place: {
    name: t('flexmatica.guide.place.name', 'Where you keep stock'),
    title: t('flexmatica.guide.place.title', 'Where do you keep your stock?'),
    text: t('flexmatica.guide.place.text', 'A shop, a stockroom or a garage works too. If you only sell services, you can skip this.'),
    note: t('flexmatica.guide.place.note', 'Stock always has a place. One shelf is enough to start, and you can add more any time.'),
    picture: 'shelves',
  },
  product: {
    name: t('flexmatica.guide.product.name', 'What you sell'),
    title: t('flexmatica.guide.product.title', 'Add something you sell'),
    text: t('flexmatica.guide.product.text', 'Start with one product. Pictures, sizes and more prices can come later.'),
    note: t('flexmatica.guide.product.note', 'After this, every order and delivery keeps the stock number up to date for you.'),
    picture: 'carton',
  },
  customer: {
    name: t('flexmatica.guide.customer.name', 'Who you sell to'),
    title: t('flexmatica.guide.customer.title', 'Add a customer'),
    text: t('flexmatica.guide.customer.text', 'It can be a company or a person. A name is enough to start.'),
    note: t('flexmatica.guide.customer.note', 'Their quotes, orders and invoices come together on one page.'),
    picture: 'people',
  },
  team: {
    name: t('flexmatica.guide.team.name', 'Your team'),
    title: t('flexmatica.guide.team.title', 'Add someone from your team'),
    text: t('flexmatica.guide.team.text', 'If you work alone, you can skip this.'),
    note: t('flexmatica.guide.team.note', 'Everyone signs in with their own name, so you can always see who changed what.'),
    picture: 'badges',
  },
  sale: {
    name: t('flexmatica.guide.sale.name', 'Your first sale'),
    title: t('flexmatica.guide.sale.title', 'Go through one sale'),
    text: t('flexmatica.guide.sale.text', 'An order, the goods that leave, the invoice and the payment. Every sale after this works the same way.'),
    note: t('flexmatica.guide.sale.note', 'This makes a real order and uses a real invoice number, so pick a sale you made, or skip this for now.'),
    picture: 'clipboard',
  },
})
