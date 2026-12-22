import { asValue } from 'awilix'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import { approvalGate } from './lib/gate'

export function register(container: AppContainer) {
  container.register({ approvalGate: asValue(approvalGate) })
}
