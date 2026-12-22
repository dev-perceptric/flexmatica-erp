import PrintCreditNote from '../../../../components/PrintCreditNote'

export default async function PrintCreditNotePage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <PrintCreditNote id={id} />
}
