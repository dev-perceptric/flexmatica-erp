import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import InvoiceDetail from '../../../components/InvoiceDetail'

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><InvoiceDetail id={id} /></PageBody></Page>
}
