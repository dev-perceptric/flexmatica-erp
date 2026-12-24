"use client"

import * as React from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { CheckCircle2 } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { dismissOperation, useLastOperation } from '@open-mercato/ui/backend/operations/store'
import { PageHeader } from '@open-mercato/ui/backend/Page'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { Progress } from '@open-mercato/ui/primitives/progress'
import { StepIndicator } from '@open-mercato/ui/primitives/step-indicator'
import { Picture } from '../../../../components/pictures/Picture'
import type { PictureName } from '../../../../components/pictures/names'
import { SETUP_STEPS, type SetupGuide, type SetupStep } from '../../types'
import { CompanyStep } from './CompanyStep'
import { CustomerStep } from './CustomerStep'
import { PlaceStep } from './PlaceStep'
import { ProductStep } from './ProductStep'
import { SaleStep, STAGE_PICTURES, stageOf } from './SaleStep'
import type { Moves } from './StepForm'
import { TeamStep } from './TeamStep'
import { send } from './save'
import { stepTexts } from './texts'

const SCREENS = ['start', ...SETUP_STEPS, 'end'] as const
type Screen = (typeof SCREENS)[number]
const isScreen = (value: string | null): value is Screen => SCREENS.some((screen) => screen === value)

/** Goes to another screen without loading the page again. The browser's back button works too. */
function show(screen: Screen) {
  window.history.pushState(null, '', screen === 'start' ? '/backend/setup' : `/backend/setup?step=${screen}`)
}

/** Sets up a company, one small step at a time, and then goes through its first sale. */
export default function SetupPage() {
  const t = useT()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const asked = useSearchParams().get('step')
  const screen: Screen = isScreen(asked) ? asked : 'start'
  const loadError = t('flexmatica.guide.loadError', 'We could not load the setup guide.')
  const { data: guide, isLoading, error, refetch } = useQuery({
    queryKey: ['flexmatica', 'setup', 'guide', scopeVersion],
    queryFn: async () => {
      const read = () => readApiResultOrThrow<SetupGuide>('/api/flexmatica/setup/guide', undefined, { errorMessage: loadError })
      const found = await read()
      if (found.isPrepared) return found
      await send('PUT', '/api/flexmatica/setup', { prepare: true })
      return read()
    },
  })
  const reload = React.useCallback(() => queryClient.invalidateQueries({ queryKey: ['flexmatica', 'setup'] }), [queryClient])
  const heading = React.useRef<HTMLHeadingElement>(null)
  const before = React.useRef(screen)

  // A new screen starts at the top. Someone who uses the keyboard or a screen reader starts there too.
  React.useEffect(() => {
    if (before.current === screen) return
    before.current = screen
    heading.current?.focus()
  }, [screen])

  // A step often saves several records. The bar that takes back only the last one would leave the step half done. Everything can still be undone in the history.
  const undoToken = useLastOperation()?.undoToken
  React.useEffect(() => { if (undoToken) dismissOperation(undoToken) }, [undoToken])

  if (isLoading) return <LoadingMessage label={t('flexmatica.guide.loading', 'Loading the setup guide…')} />
  if (error || !guide) return <ErrorMessage label={loadError} action={<Button type="button" variant="outline" size="sm" onClick={() => { void refetch() }}>{t('app.actions.retry', 'Try again')}</Button>} />

  const texts = stepTexts(t)
  const isDone = (step: SetupStep) => guide.steps.some(({ id, done }) => id === step && done)
  const index = SCREENS.indexOf(screen)
  const moves: Moves = { back: () => show(SCREENS[Math.max(0, index - 1)]), next: () => show(SCREENS[Math.min(SCREENS.length - 1, index + 1)]) }

  if (screen === 'start') return <Start guide={guide} heading={heading} isDone={isDone} />

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={t('flexmatica.guide.title', 'Set up {company}', { company: guide.company.businessName || guide.company.companyName })} />
      <nav aria-label={t('flexmatica.guide.steps', 'Steps')}>
        <div className="space-y-2 xl:hidden">
          {screen === 'end' ? null : <p className="text-sm text-muted-foreground">{t('flexmatica.guide.position', 'Step {number} of {total}', { number: index, total: SETUP_STEPS.length })}</p>}
          <Progress value={Math.min(index, SETUP_STEPS.length)} max={SETUP_STEPS.length} aria-hidden="true" />
        </div>
        <StepIndicator
          className="hidden flex-wrap gap-x-3 gap-y-2 xl:flex"
          showNumbers
          clickableStatuses={['pending', 'current', 'complete']}
          onStepClick={(id) => { if (isScreen(id)) show(id) }}
          steps={SETUP_STEPS.map((id) => ({ id, label: texts[id].name, status: id === screen ? 'current' : isDone(id) ? 'complete' : 'pending' }))}
        />
      </nav>
      {screen === 'end' ? <End heading={heading} left={SETUP_STEPS.filter((step) => !isDone(step))} /> : <Step key={screen} step={screen} guide={guide} heading={heading} reload={reload} moves={moves} />}
    </div>
  )
}

type Heading = React.RefObject<HTMLHeadingElement | null>

/** The form on one side, the picture that goes with it on the other. */
function Panel({ title, text, heading, picture, note, children }: { title: string; text: string; heading: Heading; picture: PictureName; note: string; children: React.ReactNode }) {
  return (
    <section className="grid overflow-hidden rounded-xl border bg-card lg:grid-cols-5" aria-labelledby="setup-step-title">
      <div className="min-w-0 p-5 sm:p-8 lg:col-span-3">
        <h2 id="setup-step-title" ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none sm:text-2xl">{title}</h2>
        <p className="mt-2 mb-6 max-w-xl text-sm text-muted-foreground">{text}</p>
        {children}
      </div>
      <aside className="order-first flex flex-col items-center justify-center gap-2 border-b bg-muted/30 p-4 text-center sm:p-8 lg:order-last lg:col-span-2 lg:gap-4 lg:border-b-0 lg:border-l">
        <Picture name={picture} className="max-w-44 lg:w-104 lg:max-w-none" />
        <p className="max-w-xs text-sm text-muted-foreground">{note}</p>
      </aside>
    </section>
  )
}

function Step({ step, guide, heading, reload, moves }: { step: SetupStep; guide: SetupGuide; heading: Heading; reload: () => Promise<void>; moves: Moves }) {
  const t = useT()
  const [isShippingSkipped, setShippingSkipped] = React.useState(false)
  const { title, text, note, picture } = stepTexts(t)[step]
  const stage = stageOf(guide.sale, isShippingSkipped)
  const props = { guide, reload, moves }
  return (
    <Panel title={title} text={text} note={note} heading={heading} picture={step === 'sale' ? (stage ? STAGE_PICTURES[stage] : 'coins') : picture}>
      {step === 'company' ? <CompanyStep {...props} /> : null}
      {step === 'place' ? <PlaceStep {...props} /> : null}
      {step === 'product' ? <ProductStep {...props} /> : null}
      {step === 'customer' ? <CustomerStep {...props} /> : null}
      {step === 'team' ? <TeamStep {...props} /> : null}
      {step === 'sale' ? <SaleStep {...props} isShippingSkipped={isShippingSkipped} skipShipping={() => setShippingSkipped(true)} goTo={show} /> : null}
    </Panel>
  )
}

/** What is going to happen, with a small picture for each step. */
function Start({ guide, heading, isDone }: { guide: SetupGuide; heading: Heading; isDone: (step: SetupStep) => boolean }) {
  const t = useT()
  const texts = stepTexts(t)
  const next = SETUP_STEPS.find((step) => !isDone(step))
  const isNew = !SETUP_STEPS.some(isDone)
  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <section className="grid items-center gap-4 rounded-xl border bg-card p-5 sm:p-8 lg:grid-cols-5" aria-labelledby="setup-start-title">
        <div className="space-y-3 lg:col-span-3">
          <h1 id="setup-start-title" ref={heading} tabIndex={-1} className="text-2xl font-semibold outline-none sm:text-3xl">
            {t('flexmatica.guide.start.title', 'Set up {company}', { company: guide.company.businessName || guide.company.companyName })}
          </h1>
          <p className="max-w-xl text-muted-foreground">{t('flexmatica.guide.start.text', 'This guide covers your company details, warehouse, products, customers, users and first sales order. It takes about ten minutes. You can skip any step and return later, because your progress is saved.')}</p>
          <div className="flex flex-wrap gap-2 pt-3">
            <Button type="button" size="lg" onClick={() => show(next ?? 'end')}>
              {isNew ? t('flexmatica.guide.start.button', 'Start') : next ? t('flexmatica.guide.start.resume', 'Continue with: {step}', { step: texts[next].name }) : t('flexmatica.guide.start.next', 'See what comes next')}
            </Button>
          </div>
        </div>
        <Picture name="shop" className="order-first mx-auto max-w-56 lg:order-last lg:col-span-2 lg:max-w-80" />
      </section>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {SETUP_STEPS.map((step, index) => (
          <li key={step} className="relative flex items-center gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-muted/40 sm:block has-focus-visible:shadow-focus">
            <Picture name={texts[step].picture} className="w-24 shrink-0 sm:mx-auto sm:w-full sm:max-w-52" />
            <div className="flex flex-1 items-center gap-2 sm:mt-2">
              <a
                href={`/backend/setup?step=${step}`}
                className="flex-1 font-medium outline-none after:absolute after:inset-0"
                onClick={(event) => { if (event.metaKey || event.ctrlKey || event.shiftKey) return; event.preventDefault(); show(step) }}
              >
                {index + 1}. {texts[step].name}
              </a>
              {isDone(step) ? <CheckCircle2 className="size-5 shrink-0 text-status-success-icon" aria-label={t('flexmatica.guide.done', 'Done')} /> : null}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** The last screen: what is left, and good things to do next. */
function End({ heading, left }: { heading: Heading; left: SetupStep[] }) {
  const t = useT()
  const texts = stepTexts(t)
  const ideas = [
    { href: '/backend/purchase-orders/create', name: t('flexmatica.guide.end.buy', 'Create a purchase order'), text: t('flexmatica.guide.end.buyText', 'Post the goods receipt when it arrives, and inventory is updated.') },
    { href: '/backend/sales/documents/create?kind=quote', name: t('flexmatica.guide.end.quote', 'Send a quote'), text: t('flexmatica.guide.end.quoteText', 'Your customer accepts it online, and it converts to a sales order.') },
    { href: '/backend/reports/sales', name: t('flexmatica.guide.end.reports', 'Review your reports'), text: t('flexmatica.guide.end.reportsText', 'Sales, gross profit, inventory valuation and accounts receivable.') },
    { href: '/backend/config/features', name: t('flexmatica.guide.end.features', 'Enable additional modules'), text: t('flexmatica.guide.end.featuresText', 'For example, time tracking, payment links or a customer portal.') },
  ]
  return (
    <Panel
      heading={heading}
      picture="shop"
      title={left.length ? t('flexmatica.guide.end.open', 'Some steps are incomplete') : t('flexmatica.guide.end.title', 'Setup complete')}
      text={left.length ? t('flexmatica.guide.end.almostText', 'Complete them now, or come back later.') : t('flexmatica.guide.end.text', 'Your company is configured for daily operations. Here are some recommended next steps.')}
      note={t('flexmatica.guide.end.note', 'You can open this guide again under Settings, Setup guide.')}
    >
      {left.length ? (
        <div className="mb-6 flex flex-wrap gap-2">
          {left.map((step) => <Button key={step} type="button" variant="outline" onClick={() => show(step)}>{texts[step].name}</Button>)}
        </div>
      ) : null}
      <ul className="grid gap-3 sm:grid-cols-2">
        {ideas.map(({ href, name, text }) => (
          <li key={href}>
            <Link href={href} className="block h-full rounded-lg border p-4 text-sm hover:bg-muted/40">
              <span className="block font-medium">{name}</span>
              <span className="mt-1 block text-muted-foreground">{text}</span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="mt-8 border-t pt-4"><Button asChild><Link href="/backend">{t('flexmatica.guide.end.home', 'Go to Home')}</Link></Button></div>
    </Panel>
  )
}
