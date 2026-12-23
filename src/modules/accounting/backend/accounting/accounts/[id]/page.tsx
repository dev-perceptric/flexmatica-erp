import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import AccountDetail from '../../../../components/AccountDetail'

export default async function AccountDetailPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><AccountDetail id={id} /></PageBody></Page>
}
