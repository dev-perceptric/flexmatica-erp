import PrintOrder from '../../../../components/OrderSheet'

export default async function PrintOrderPage({ params }: { params: Promise<{ id: string }> | { id: string } }) {
  const { id } = await params
  return <PrintOrder id={id} />
}
