import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import BillForm from '../../../../components/BillForm'

export default async function BillFormPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><BillForm id={id} /></PageBody></Page>
}
