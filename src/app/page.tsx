import { redirect } from 'next/navigation'
import { getAuthFromCookies } from '@open-mercato/shared/lib/auth/server'

/** The address without a path. It sends people into the app, or to the sign-in page first. */
export default async function Home() {
  redirect((await getAuthFromCookies()) ? '/backend' : '/login')
}
