import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import SupplierForm from '../../../components/SupplierForm'

export default async function SupplierFormPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <Page><PageBody><SupplierForm id={id} /></PageBody></Page>
}
