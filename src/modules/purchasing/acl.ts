const feature = (id: string, title: string, dependsOn: string[] = []) => ({ id: `purchasing.${id}`, title, module: 'purchasing', dependsOn: dependsOn.map((other) => `purchasing.${other}`) })

export const features = [
  feature('suppliers.view', 'View suppliers'),
  feature('suppliers.manage', 'Manage suppliers', ['suppliers.view']),
  feature('orders.view', 'View purchase orders and goods receipts, with prices', ['suppliers.view']),
  feature('orders.manage', 'Create, place and cancel purchase orders', ['orders.view']),
  feature('receipts.manage', 'Post and cancel goods receipts', ['orders.view']),
  feature('bills.view', 'View supplier bills', ['suppliers.view']),
  feature('bills.manage', 'Create supplier bills and record payments', ['bills.view', 'orders.view']),
  // Costs show how much is earned on each product, so staff who only sell don't get these.
  feature('costs.view', 'View product costs'),
  feature('costs.manage', 'Manage product costs', ['costs.view']),
]

export default features
