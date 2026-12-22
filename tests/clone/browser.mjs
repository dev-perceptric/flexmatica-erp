// Opens the app in a real browser for the click-through checks. Set CHROMIUM_PATH to use an installed browser.
// Set SHOTS to a folder to save a picture of every step.
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { base } from './lib.mjs'

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })

/** Signs in and returns a page, plus `step`, which runs one named part and keeps going when it fails. */
export async function open(prefix, { email = 'admin@acme.com', password = 'secret', phone = false } = {}) {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
  const context = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1360, height: 950 }, isMobile: phone, hasTouch: phone })
  context.setDefaultTimeout(12_000)
  if (email) await context.request.post(`${base}/api/auth/login`, { form: { email, password } })
  await context.addCookies([{ name: 'om_cookie_notice_ack', value: 'ack', url: base }, { name: 'om_demo_notice_ack', value: 'ack', url: base }])
  await context.addInitScript(() => { window.print = () => { window.printed = true } })
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', (error) => problems.push(`page error: ${error.message.slice(0, 300)}`))
  page.on('console', (message) => { if (message.type() === 'error' && !/favicon|status of 4(09|22)/.test(message.text())) problems.push(`console: ${message.text().slice(0, 300)} ${/status of/.test(message.text()) ? message.location().url : ""}`) })
  let count = 0
  let failed = 0
  const shot = (name) => (shots ? page.screenshot({ path: `${shots}/${prefix}-${String(++count).padStart(2, '0')}-${name.replace(/\W+/g, '-').toLowerCase()}.png`, fullPage: true }) : null)
  return {
    page, context, shot,
    go: (path) => page.goto(base + path),
    /** The first page after signing in loads its forms again once the app knows the company. Wait for that before typing. */
    settled: () => page.waitForLoadState('networkidle').catch(() => {}),
    /** `needed`: the later steps can't work without this one, so stop when it fails. */
    async step(name, work, { needed = false } = {}) {
      try { await work(); console.log(`PASS ${name}`) } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error.message.split('\n').slice(0, 3).join(' | ').slice(0, 400)}`) }
      await shot(name)
      if (needed && failed) { console.log('Stopped here, because the next steps build on this one.'); await browser.close(); process.exit(1) }
    },
    action: async (name) => { await page.getByRole('button', { name: 'Actions', exact: true }).hover(); await page.getByRole('menuitem', { name }).click() },
    dialog: () => page.getByRole('dialog').or(page.getByRole('alertdialog')).last(),
    /** For steps that ask for something that is not there on purpose. */
    forgetProblems: () => { problems.length = 0 },
    async tab(name) { await page.getByRole('button', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first().click() },
    async close() {
      for (const problem of new Set(problems)) console.log(`FAIL ${problem}`)
      await browser.close()
      return failed + new Set(problems).size
    },
  }
}
