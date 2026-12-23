import type { EntityManager } from '@mikro-orm/postgresql'
import { hashAuthToken } from '@open-mercato/core/modules/auth/lib/tokenHash'
import { Organization } from '@open-mercato/core/modules/directory/data/entities'
import { SalesQuote, SalesQuoteAdjustment, SalesQuoteLine } from '@open-mercato/core/modules/sales/data/entities'
import { decimalToString, maxDecimal, subtractDecimals, sumDecimals } from '@open-mercato/shared/lib/decimal'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import type { Resolver } from '../../../lib/commandScope'
import { partOf, textOf } from '../../../lib/customers'
import { iso } from '../../../lib/lists'
import { billToOf, chargesOf } from '../../invoicing/lib/create'
import { readSettings } from '../../invoicing/lib/settings'
import type { SharedQuote } from '../types'

/** The quote behind the link a customer got by email. The token in the link is the permission. */
export async function readSharedQuote(ctx: Resolver, token: string): Promise<{ tenantId: string; view: SharedQuote } | null> {
  const em = ctx.resolve<EntityManager>('em').fork()
  const quote = await findOneWithDecryption(em, SalesQuote, { acceptanceToken: hashAuthToken(token), deletedAt: null })
  if (!quote) return null
  const scope = { tenantId: quote.tenantId, organizationId: quote.organizationId }
  const [lines, adjustments, settings, company] = await Promise.all([
    findWithDecryption(em, SalesQuoteLine, { quote: quote.id, ...scope, deletedAt: null }, { orderBy: { lineNumber: 'asc' } }, scope),
    findWithDecryption(em, SalesQuoteAdjustment, { quote: quote.id, ...scope }, { orderBy: { position: 'asc' } }, scope),
    readSettings(ctx, scope),
    findOneWithDecryption(em, Organization, { id: scope.organizationId, tenant: scope.tenantId }, {}, scope),
  ])
  const linesTotal = decimalToString(sumDecimals(lines.map((line) => line.totalNetAmount)))
  const charges = chargesOf(adjustments)
  // Whatever the lines and charges leave open still has to add up to the total the customer sees.
  const other = subtractDecimals(subtractDecimals(quote.grandTotalNetAmount, linesTotal), sumDecimals(charges.map((charge) => charge.amount)))
  const expired = Boolean(quote.validUntil && quote.validUntil.getTime() < Date.now())
  return {
    tenantId: quote.tenantId,
    view: {
      state: quote.status !== 'sent' ? 'closed' : expired ? 'expired' : 'open',
      quote: {
        number: quote.quoteNumber,
        validUntil: iso(quote.validUntil),
        currency: quote.currencyCode,
        billTo: billToOf(quote),
        linesTotal,
        tax: quote.taxTotalAmount,
        total: quote.grandTotalGrossAmount,
      },
      lines: lines.map((line) => ({
        id: line.id,
        name: line.name ?? null,
        sku: textOf(line.catalogSnapshot?.sku) ?? textOf(partOf(line.catalogSnapshot, 'variant')?.sku),
        description: line.description ?? null,
        quantity: line.quantity,
        unit: line.quantityUnit ?? null,
        unitPrice: line.unitPriceNet,
        discount: decimalToString(maxDecimal(line.discountAmount, 0)),
        taxRate: line.taxRate,
        amount: line.totalNetAmount,
      })),
      charges: other.abs().lt(0.005) ? charges : [...charges, { kind: 'other', label: null, amount: decimalToString(other) }],
      seller: { businessName: settings.businessName || (company?.name ?? ''), address: settings.address, taxId: settings.taxId },
    },
  }
}
