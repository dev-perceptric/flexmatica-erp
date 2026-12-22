import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import BillDetail from '../../../components/BillDetail'

export default async function BillDetailPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><BillDetail id={id} /></PageBody></Page>
}
