import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import EntryDetail from '../../../../components/EntryDetail'

export default async function EntryDetailPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><EntryDetail id={id} /></PageBody></Page>
}
