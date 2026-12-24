export const features = [
  { id: 'accounting.view', title: 'View the general ledger and financial statements', module: 'accounting' },
  { id: 'accounting.post', title: 'Post journal entries and reconcile bank accounts', module: 'accounting', dependsOn: ['accounting.view'] },
  { id: 'accounting.manage', title: 'Activate accounting, manage the chart of accounts and close periods', module: 'accounting', dependsOn: ['accounting.view'] },
]

export default features
