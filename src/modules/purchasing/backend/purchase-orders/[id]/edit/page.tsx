import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import OrderForm from '../../../../components/OrderForm'

export default async function OrderFormPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><OrderForm id={id} /></PageBody></Page>
}
