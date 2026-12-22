import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import type { BillTo } from '../types'
import { addressLines } from './format'

/** Who an invoice or credit note is for. */
export function customerParty(t: TranslateFn, { name, contact, email, address }: BillTo) {
  return {
    label: t('invoicing.sheet.billTo', 'Bill to'),
    name: name ?? t('invoicing.sheet.noCustomer', 'No customer on the order'),
    lines: [
      contact !== name ? contact : null,
      ...(address ? addressLines(address).filter((line) => line !== name) : []),
      address?.taxId ? t('invoicing.sheet.taxId', 'Tax ID: {taxId}', { taxId: address.taxId }) : null,
      email,
    ].filter((line): line is string => Boolean(line)),
  }
}
