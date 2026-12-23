export const features = [
  { id: 'accounting.view', title: 'See the books and the financial statements', module: 'accounting' },
  { id: 'accounting.post', title: 'Add journal entries and match the bank', module: 'accounting', dependsOn: ['accounting.view'] },
  { id: 'accounting.manage', title: 'Turn accounting on, change accounts and lock months', module: 'accounting', dependsOn: ['accounting.view'] },
]

export default features
