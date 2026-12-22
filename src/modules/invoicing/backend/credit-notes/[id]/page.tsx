import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import CreditNoteDetail from '../../../components/CreditNoteDetail'

export default async function CreditNotePage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><CreditNoteDetail id={id} /></PageBody></Page>
}
