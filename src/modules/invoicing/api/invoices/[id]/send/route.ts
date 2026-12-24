import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager } from '@mikro-orm/postgresql'
import { SalesInvoice } from '@open-mercato/core/modules/sales/data/entities'
import type { CommandBus } from '@open-mercato/shared/lib/commands'
import { parseBooleanWithDefault } from '@open-mercato/shared/lib/boolean'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { isEmailDeliveryConfigured } from '@open-mercato/shared/lib/email/config'
import { sendEmail } from '@open-mercato/shared/lib/email/send'
import { detectLocale } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { formatDay, formatMoney } from '../../../../components/format'
import { InvoiceEmail } from '../../../../emails/InvoiceEmail'
import { withDetails } from '../../../../lib/details'
import { answer, errorSchema, readBody } from '../../../../../../lib/http'
import { readInvoice } from '../../../../lib/read'

const logger = createLogger('invoicing')

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['sales.invoices.manage'], rateLimit: { points: 30, duration: 300, keyPrefix: 'invoice-email' } },
}

const sendSchema = z.strictObject({ to: z.string().trim().max(320).pipe(z.email()), message: z.string().trim().max(2000).optional() })
type Params = { params: { id: string } | Promise<{ id: string }> }

const isTest = () => parseBooleanWithDefault(process.env.OM_TEST_MODE, false)
const originOf = (req: Request) => (process.env.APP_URL?.trim() || new URL(req.url).origin).replace(/\/$/, '')

export async function POST(req: Request, { params }: Params) {
  return answer(req, async ({ ctx, reach, userId, translate }) => {
    const id = z.uuid().parse((await params).id)
    const { to, message } = sendSchema.parse(await readBody(req))
    const found = await readInvoice(ctx.container, reach, id)
    if (!found) throw new CrudHttpError(404, { error: translate('invoicing.errors.notFound', 'We could not find this invoice.') })
    const { invoice, seller, order, sharePath } = found
    if (invoice.status === 'canceled') throw new CrudHttpError(422, { error: translate('invoicing.errors.sendCanceled', 'This invoice is canceled, so it cannot be sent.') })
    if (!isEmailDeliveryConfigured() && !isTest()) {
      throw new CrudHttpError(422, { error: translate('invoicing.errors.noEmail', 'Email is not configured. Copy the link and send it yourself, or ask your administrator to connect an email service.') })
    }
    const scope = { tenantId: reach.tenantId, organizationId: order.organizationId }
    const guard = await runRouteMutationGuards({
      container: ctx.container,
      req,
      auth: { ...scope, userId },
      input: { resourceKind: 'sales.invoice', resourceId: id, operation: 'custom', mutationPayload: { to } },
    })
    if (!guard.ok) return guard.response

    const locale = await detectLocale()
    const money = (amount: string) => formatMoney(amount, invoice.currency, locale)
    const subject = translate('invoicing.email.subject', 'Invoice {number} from {business}', { number: invoice.number, business: seller.businessName })
    try {
      await sendEmail({
        to,
        subject,
        react: InvoiceEmail({
          url: `${originOf(req)}${sharePath}`,
          copy: {
            preview: subject,
            heading: translate('invoicing.sheet.label', 'Invoice {number}', { number: invoice.number }),
            message: message || null,
            total: translate('invoicing.email.total', 'Total: {amount}', { amount: money(invoice.total) }),
            due: Number(invoice.due) > 0
              ? translate('invoicing.email.due', 'Balance due: {amount} by {date}', { amount: money(invoice.due), date: formatDay(invoice.dueDate, locale) })
              : translate('invoicing.email.nothingDue', 'This invoice has no balance due.'),
            button: translate('invoicing.email.button', 'View invoice'),
            footer: translate('invoicing.email.footer', 'Sent by {business}', { business: seller.businessName }),
          },
        }),
        ...scope,
      })
    } catch (err) {
      logger.error('The invoice was not emailed', { invoiceId: id, err })
      throw new CrudHttpError(422, { error: translate('invoicing.errors.emailFailed', 'We could not send the email. Please check the address and your email service, then try again.') })
    }

    // The email is out at this point, so a problem with the date must not look like a failed email.
    try {
      const saved = await ctx.container.resolve<EntityManager>('em').fork().findOneOrFail(SalesInvoice, { id, ...scope })
      await ctx.container.resolve<CommandBus>('commandBus').execute('sales.invoices.update', {
        input: { id, ...scope, metadata: withDetails(saved.metadata, { sentAt: new Date().toISOString() }) },
        ctx: { ...ctx, selectedOrganizationId: scope.organizationId },
      })
    } catch (err) {
      logger.error('The invoice was emailed, but the date was not saved', { invoiceId: id, err })
    }
    await guard.runAfterSuccess()
    return NextResponse.json({ id })
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Invoices',
  summary: 'Email an invoice',
  methods: {
    POST: {
      summary: 'Email the customer a link to the invoice',
      requestBody: { contentType: 'application/json', schema: sendSchema },
      responses: [
        { status: 200, description: 'Sent', schema: z.object({ id: z.uuid() }) },
        { status: 404, description: 'Invoice not found', schema: errorSchema },
        { status: 422, description: 'Email is not set up, or the invoice is canceled', schema: errorSchema },
      ],
    },
  },
}
