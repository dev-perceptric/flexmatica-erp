const feature = (id: string, title: string, dependsOn: string[] = []) => ({ id: `approvals.${id}`, title, module: 'approvals', dependsOn: dependsOn.map((other) => `approvals.${other}`) })

export const features = [
  feature('view', 'See approval requests, with order totals'),
  feature('decide', 'Approve or decline orders', ['view']),
  feature('settings.manage', 'Choose which orders need approval', ['view']),
]

export default features
