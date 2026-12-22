import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import OrderDetail from '../../../components/OrderDetail'

export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><OrderDetail id={id} /></PageBody></Page>
}
