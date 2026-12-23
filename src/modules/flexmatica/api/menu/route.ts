import { NextResponse } from 'next/server'
import { GET as readMenu } from '@open-mercato/core/modules/auth/api/admin/nav'
import { getAuthFromRequest } from '@open-mercato/shared/lib/auth/server'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { documented } from '../../../../lib/http'
import { partsOf } from '../../lib/currentParts'

export const metadata = { GET: { requireAuth: true } }

/**
 * Open Mercato's menu, without the permission for the AI assistant when the company keeps it off. The app shows its
 * AI buttons by that permission. The assistant itself still checks what the user may really do.
 */
export async function GET(req: Request) {
  const response = await readMenu(req)
  if (!response.ok || (await partsOf(await getAuthFromRequest(req), req)).includes('ai')) return response
  const menu = (await response.json()) as { grantedFeatures?: string[] }
  return NextResponse.json({ ...menu, grantedFeatures: menu.grantedFeatures?.filter((feature) => !feature.startsWith('ai_assistant.')) })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'Flexmatica',
  summary: 'The menu of the signed-in user',
  methods: { GET: { summary: 'Get the menu and what the user may see', responses: [documented.one] } },
}
