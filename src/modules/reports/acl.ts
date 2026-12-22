const feature = (id: string, title: string) => ({ id: `reports.${id}`, title, module: 'reports' })

export const features = [
  feature('sales.view', 'See the sales report'),
  feature('profit.view', 'See profit and what the stock is worth'),
  feature('stock.view', 'See which products run low'),
  feature('money.view', 'See money owed to you and money you owe'),
]

export default features
