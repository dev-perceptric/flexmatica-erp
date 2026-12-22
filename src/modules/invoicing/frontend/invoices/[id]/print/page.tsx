import PrintInvoice from '../../../../components/PrintInvoice'

export default async function PrintInvoicePage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <PrintInvoice id={id} />
}
