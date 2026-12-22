const feature = (id: string, title: string, dependsOn: string[] = []) => ({ id: `purchasing.${id}`, title, module: 'purchasing', dependsOn: dependsOn.map((other) => `purchasing.${other}`) })

export const features = [
  feature('suppliers.view', 'See suppliers'),
  feature('suppliers.manage', 'Add and change suppliers', ['suppliers.view']),
  feature('orders.view', 'See purchase orders and receipts, with prices', ['suppliers.view']),
  feature('orders.manage', 'Make, place and cancel purchase orders', ['orders.view']),
  feature('receipts.manage', 'Receive goods and cancel receipts', ['orders.view']),
  feature('bills.view', 'See supplier bills', ['suppliers.view']),
  feature('bills.manage', 'Add supplier bills and record payments', ['bills.view', 'orders.view']),
  // Costs show how much is earned on each product, so staff who only sell don't get these.
  feature('costs.view', 'See what products cost'),
  feature('costs.manage', 'Set what a product costs', ['costs.view']),
]

export default features
