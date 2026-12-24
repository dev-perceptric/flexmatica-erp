const feature = (id: string, title: string, dependsOn: string[] = []) => ({ id: `approvals.${id}`, title, module: 'approvals', dependsOn: dependsOn.map((other) => `approvals.${other}`) })

export const features = [
  feature('view', 'View approval requests, with order totals'),
  feature('decide', 'Approve or reject orders', ['view']),
  feature('settings.manage', 'Manage approval rules', ['view']),
]

export default features
