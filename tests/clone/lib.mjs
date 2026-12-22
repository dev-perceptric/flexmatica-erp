// Small helpers shared by the clone checks.
export const base = process.env.BASE_URL || 'http://localhost:3000'

export async function signIn(email, password = 'secret') {
  const response = await fetch(`${base}/api/auth/login`, { method: 'POST', body: new URLSearchParams({ email, password }) })
  const body = await response.json().catch(() => ({}))
  if (!body.token) throw new Error(`sign in failed for ${email}: ${response.status} ${JSON.stringify(body).slice(0, 200)}`)
  const claims = JSON.parse(Buffer.from(body.token.split('.')[1], 'base64url').toString())
  return { token: body.token, tenantId: claims.tenantId, organizationId: claims.orgId, userId: claims.sub }
}

export async function call(session, method, path, data, headers = {}) {
  const form = data instanceof FormData
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(session?.token ? { authorization: `Bearer ${session.token}` } : {}),
      ...(data && !form ? { 'content-type': 'application/json' } : {}),
      ...headers,
    },
    body: data ? (form ? data : JSON.stringify(data)) : undefined,
  })
  const text = await response.text()
  let body = text
  try { body = JSON.parse(text) } catch {}
  return { status: response.status, ok: response.ok, body, headers: response.headers }
}

export async function must(session, method, path, data, headers) {
  const result = await call(session, method, path, data, headers)
  if (!result.ok) throw new Error(`${method} ${path} -> ${result.status} ${JSON.stringify(result.body).slice(0, 300)}`)
  return result.body
}

export const idOf = (body) => body?.id ?? body?.entityId ?? body?.item?.id ?? body?.result?.id

export async function waitFor(check, ms = 15000) {
  const end = Date.now() + ms
  let last
  while (Date.now() < end) {
    last = await check()
    if (last) return last
    await new Promise((done) => setTimeout(done, 500))
  }
  return last
}
