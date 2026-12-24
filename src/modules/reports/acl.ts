const feature = (id: string, title: string) => ({ id: `reports.${id}`, title, module: 'reports' })

export const features = [
  feature('sales.view', 'View the sales report'),
  feature('profit.view', 'View gross profit and inventory valuation'),
  feature('stock.view', 'View the reorder report'),
  feature('money.view', 'View accounts receivable and accounts payable'),
]

export default features
