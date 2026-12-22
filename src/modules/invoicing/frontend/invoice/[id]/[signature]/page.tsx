import SharedInvoicePage from '../../../../components/SharedInvoicePage'

type Params = { id: string; signature: string }

export default async function InvoiceForCustomerPage({ params }: { params: Promise<Params> | Params }) {
  const { id, signature } = await params
  return <SharedInvoicePage id={id} signature={signature} />
}
