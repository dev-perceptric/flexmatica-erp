import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import OrdersTable from '../../components/OrdersTable'

export default function OrdersTablePage() {
  return <Page><PageBody><OrdersTable awaiting /></PageBody></Page>
}
