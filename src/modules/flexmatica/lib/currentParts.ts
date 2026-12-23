import { resolveFeatureCheckContext } from '@open-mercato/core/modules/directory/utils/organizationScope'
import type { AuthContext } from '@open-mercato/shared/lib/auth/server'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { Part } from './parts'
import { readSettings } from './settings'

type RequestLike = NonNullable<Parameters<typeof resolveFeatureCheckContext>[0]['request']>

/** The extra features of the company the signed-in user works in now. The menu finds that company the same way. */
export async function partsOf(auth: AuthContext, request: RequestLike): Promise<Part[]> {
  if (!auth) return []
  const container = await createRequestContainer()
  const { organizationId, scope } = await resolveFeatureCheckContext({ container, auth, request })
  const tenantId = scope.tenantId ?? auth.tenantId
  return tenantId && organizationId ? (await readSettings(container, { tenantId, organizationId })).parts : []
}
