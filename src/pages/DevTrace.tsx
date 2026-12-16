import { useState, useRef, useEffect, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, X } from 'lucide-react'
import { BrandScope } from '@/branding/BrandScope'
import { CommandButton } from '@/components/interfaces/CommandButton'
import { InterfaceChooser } from '@/components/interfaces/InterfaceChooser'
import { RibbonPaneColumns, RibbonPaneHost } from '@/components/interfaces/RibbonTaskPane'
import { WorkspaceHeader } from '@/components/interfaces/WorkspaceHeader'
import { WorkspaceTools } from '@/components/interfaces/WorkspaceTools'
import { ThemeModeButton, useThemeModeItems } from '@/components/interfaces/ThemeModeButton'
import { useRibbonPreferences } from '@/components/interfaces/ribbonPreferences'
import { interfacePreferences } from '@/components/interfaces/interfacePreference'
import { workspaceFrameProps } from '@/components/interfaces/workspaceFrame'
import { WorkspaceKitProvider, type CommandState } from '@/components/interfaces/workspaceKit'
import { downloadText } from '@/lib/download'
import { traceKit, type TraceCommand } from './dev-trace/traceKit'
import { TRACE_DEPLOYMENT } from './dev-trace/deployment'
import projectUrl from './dev-trace/project.json?url'
import geoUrl from './dev-trace/geosampa.json?url'
import type { Facility, MapMode } from './dev-trace/TraceMap'
import { Button } from '@/components/ui/button'
import { DialogShell } from '@/components/ui/dialog-shell'
import {
  useMetricSummaryPreferences,
  type MetricSummaryOptions,
  MetricSummarySettings,
} from '@/components/ui/metric-summary'
import { LanguageContext, useLanguage, translations, type Language } from './dev-trace/language'
import { ledgerCsv, publicCsv, totals, plan, setClaim, type Project, type Material } from './dev-trace/model'
import { type SiteFilter, type Scope, type Section, type Dialog, type Actions } from './dev-trace/shared'
import { Overview, Pickups, useMetrics } from './dev-trace/Overview'
import { loadId, type LoadId } from './dev-trace/journeys'
import { LoadTrail } from './dev-trace/LoadTrail'
import { TraceDialog, Evidence } from './dev-trace/Evidence'
import { Routes, Market, saveRoute } from './dev-trace/Operations'
import { Atlas, Reports, SourcesDialog } from './dev-trace/Public'
import './dev-trace/trace.css'

const pages = {
  pickups: Pickups,
  routes: Routes,
  evidence: Evidence,
  market: Market,
  report: Reports,
  atlas: Atlas,
}
const preferences = interfacePreferences('trace', 'ribbon')
const key = 'pgmaps:trace:v1'
function restore(initial: Project): Project {
  try {
    const stored = localStorage.getItem(key)
    if (stored) {
      const p: Project = JSON.parse(stored)
      if (
        p.schemaVersion === 1 &&
        p.cooperative.id === initial.cooperative.id &&
        p.vehicles.length === 2 &&
        p.buyers.length === 9 &&
        p.batches.length >= 6
      ) {
        totals(p)
        plan(p)
        return p
      }
    }
  } catch {
    /* Fall back to the sample if browser storage is unavailable or invalid. */
  }
  return initial
}

export default function DevTrace() {
  const [params, setParams] = useSearchParams()
  const language = params.get('lang') === 'pt' ? 'pt' : 'en'
  const config = useMemo(() => traceKit(translations(language)), [language])
  const [sample, setSample] = useState<{ initial: Project; geo: Facility[] } | null>(null)
  const [failed, fail] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    async function load(url: string) {
      const response = await fetch(url, { signal: controller.signal })
      if (!response.ok) throw Error(response.statusText)
      return response.json()
    }
    Promise.all([load(projectUrl), load(geoUrl)])
      .then(([initial, geo]) => {
        if (!controller.signal.aborted) setSample({ initial, geo })
      })
      .catch(() => {
        if (!controller.signal.aborted) fail(true)
      })
    return () => controller.abort()
  }, [])
  if (failed)
    return (
      <p role="alert" className="p-6">
        {language === 'pt'
          ? 'Não foi possível abrir os dados da demonstração. Recarregue a página.'
          : 'Could not open the demo data. Reload this page to try again.'}
      </p>
    )
  if (!sample)
    return (
      <p role="status" className="p-6">
        {language === 'pt' ? 'Abrindo o Trace…' : 'Opening Trace…'}
      </p>
    )
  const content = (
    <LanguageContext.Provider value={language}>
      <WorkspaceKitProvider kit={config.kit}>
        <Workspace
          {...sample}
          config={config}
          start={params.get('tour') === '1'}
          changeLanguage={(lang) => {
            const next = new URLSearchParams(window.location.search)
            next.set('lang', lang)
            setParams(next, { replace: true })
          }}
        />
      </WorkspaceKitProvider>
    </LanguageContext.Provider>
  )
  return (
    <BrandScope>
      <div className="h-full pt-[calc(env(safe-area-inset-top)+var(--app-navbar-offset,4rem))] md:pt-0">
        <link rel="stylesheet" href={`${import.meta.env.BASE_URL}brand/access.css`} />
        {content}
      </div>
    </BrandScope>
  )
}

function Workspace({
  initial,
  geo,
  config,
  start,
  changeLanguage,
}: {
  initial: Project
  geo: Facility[]
  config: ReturnType<typeof traceKit>
  start: boolean
  changeLanguage: (lang: Language) => void
}) {
  const { t, date, lang } = useLanguage()
  const [p, setProject] = useState(() => restore(initial))
  const [previous, setPrevious] = useState<Project | null>(null)
  const [slot, setSlot] = useState<HTMLDivElement | null>(null)
  const [docked, setDocked] = useState(false)
  const [params, setParams] = useSearchParams()
  const startLoad = start ? undefined : loadId(params.get('load'))
  const [load, setLoad] = useState<LoadId>(startLoad ?? 'paper')
  const [page, setPage] = useState<Section>(startLoad ? 'trail' : 'overview')
  const isTrail = page === 'trail'
  const [choice, choose] = useState<Material>('paper')
  const [dialog, open] = useState<Dialog | null>(null)
  const [tour, setTour] = useState(start ? 0 : -1)
  const [mode, setMode] = useState<MapMode>('flows')
  const [optimize, opt] = useState(true)
  const [scope, setScope] = useState<Scope>('all')
  const [site, setSite] = useState<SiteFilter>('all')
  const [minimized, minimize] = useState(false)
  const [chooser, showChooser] = useState(false)
  const [about, showAbout] = useState(false)
  const [settings, showSettings] = useState<string | null>(null)
  const { kit, layouts, tabs, sections } = config
  const [layout, setLayout] = useState(() =>
    preferences.initialInterfaceId(layouts, params.toString(), preferences.readStoredInterface()),
  )
  const active = layouts.find((l) => l.id === layout) ?? layouts[0]
  const ribbon = active.id === 'ribbon'
  const { toolbar, reorderTabs } = useRibbonPreferences(active)
  const themeItems = useThemeModeItems()
  const summary = useMetricSummaryPreferences<MetricSummaryOptions>('pgmaps-trace-summary', {
    visible: true,
    placement: 'left',
    metrics: {},
  })
  const metrics = useMetrics(p, optimize)
  const title = t('Collection summary', 'Resumo da coleta')
  const [message, notify] = useState('')
  const [temporary, setTemporary] = useState(false)
  const main = useRef<HTMLDivElement>(null)
  const steps: { page: Section; title: string; text: string }[] = [
    {
      page: 'overview',
      title: t('Follow one collection', 'Acompanhe uma coleta'),
      text: t(
        'Horizonte is a fictional São Paulo cooperative. Select a material in the chart to find its planned pickups.',
        'Horizonte é uma cooperativa fictícia de São Paulo. Escolha um material no gráfico para localizar as coletas previstas.',
      ),
    },
    {
      page: 'routes',
      title: t('Plan the same work', 'Planeje as mesmas coletas'),
      text: t(
        'Compare list order with a shorter tour. Lower a vehicle’s capacity to see which pickups need another trip.',
        'Compare a ordem da lista com uma rota mais curta. Reduza a capacidade para ver quais coletas precisam de outra viagem.',
      ),
    },
    {
      page: 'pickups',
      title: t('Weigh once', 'Pese uma vez'),
      text: t(
        'Claim Bridge Repair Studio, then choose Weigh in. Enter 120 kg and receipt DEMO-R-012, then save.',
        'Assuma a coleta de Bridge Repair Studio e clique em Pesar. Digite 120 kg e o comprovante DEMO-R-012 e salve.',
      ),
    },
    {
      page: 'evidence',
      title: t('Reconcile the record', 'Confira o registro'),
      text: t(
        'Find the saved weight. Open Mosaic Market to compare 0.5 t declared with 480 kg received. Try the sample CSV to merge duplicate declarations.',
        'Localize a pesagem. Abra Mosaic Market para comparar 0,5 t declarada com 480 kg recebidos. Importe o CSV de exemplo para unificar duplicidades.',
      ),
    },
    {
      page: 'market',
      title: t('Use the new weight', 'Use a nova pesagem'),
      text: t(
        'The 120 kg weigh-in qualifies for the local metal offer. Test a counteroffer after delivery. Without a weight, no sale is priced.',
        'A pesagem de 120 kg atinge o mínimo da oferta local de metal. Simule uma proposta descontando o frete. Sem pesagem não há cotação de venda.',
      ),
    },
    {
      page: 'report',
      title: t('Choose what to share', 'Escolha o que compartilhar'),
      text: t(
        'Select plastic to separate missing readings from differences in weight. Print the summary without pickup details.',
        'Escolha plástico para separar pesagens pendentes das diferenças de peso. Imprima o resumo sem os dados individuais.',
      ),
    },
    {
      page: 'atlas',
      title: t('Explore real locations', 'Explore locais reais'),
      text: t(
        'Filter the 152 GeoSampa sites to 24 cooperative locations. The public catalogue contains no pickup weights.',
        'Filtre os 152 locais do GeoSampa para ver 24 locais de cooperativas. O cadastro público não contém pesagens.',
      ),
    },
    {
      page: 'trail',
      title: t('Follow the handovers', 'Acompanhe as transferências'),
      text: t(
        'Switch to the separate Porto Alegre example. Compare the glass invoice with the buyer’s receipt, then try the handcart route.',
        'Neste exemplo de Porto Alegre, compare a nota do vidro com a pesagem do comprador. Depois, veja o trajeto do carrinho.',
      ),
    },
    {
      page: 'trail',
      title: t('Design a first pilot', 'Defina o primeiro piloto'),
      text: t(
        'Which material, cooperative and authorized export should we test together first?',
        'Qual material, cooperativa e arquivo autorizado podemos testar juntos primeiro?',
      ),
    },
  ]
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => notify(''), 4000)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    const before = document.title
    document.title = isTrail ? 'Trace · Porto Alegre | DDC North' : 'Trace · São Paulo | DDC North'
    return () => {
      document.title = before
    }
  }, [isTrail])
  function changeLoad(id: LoadId) {
    setLoad(id)
    if (start) return
    const query = new URLSearchParams(params)
    query.set('load', id)
    setParams(query, { replace: true })
  }
  function go(next: Section) {
    notify('')
    if (next !== 'trail' && params.has('load')) {
      const query = new URLSearchParams(params)
      query.delete('load')
      setParams(query, { replace: true })
    }
    if (next === 'evidence' && next !== page) setScope('all')
    setPage(next)
    if (tour >= 0 && next !== steps[tour]?.page) setTour(steps.findIndex((s) => s.page === next))
    main.current?.scrollTo({ top: 0 })
  }
  function step(index: number) {
    if (index < 0 || index >= steps.length) {
      setTour(-1)
      return
    }
    go(steps[index].page)
    setTour(index)
    if (steps[index].page === 'market') choose('metal')
    if (steps[index].page === 'trail') setLoad('glass')
    if (steps[index].page === 'atlas') setSite('all')
    // The last step asks about a pilot: the data sources and the proposal sit in their own dialog.
    showAbout(index === steps.length - 1)
    if (index === 0) setMode('flows')
  }
  function update(value: Project) {
    if (value === initial) {
      setMode('flows')
      opt(true)
      setScope('all')
      setSite('all')
      setLoad('paper')
      choose('paper')
      setTour(-1)
    }
    setPrevious(p)
    setProject(value)
    try {
      localStorage.setItem(key, JSON.stringify(value))
      setTemporary(false)
    } catch {
      setTemporary(true)
    }
  }
  const actions: Actions = {
    initial,
    geo,
    p,
    update,
    open,
    go,
    choice,
    choose,
    mode,
    setMode,
    optimize,
    opt,
    scope,
    setScope,
    site,
    setSite,
  }
  const Page = page === 'overview' || page === 'trail' ? null : pages[page]
  const current = steps[tour]
  const demoStop = p.stops.find((s) => s.id === 's11')
  const demoBatch = p.batches.find((b) => b.stopId === 's11')
  const states: Partial<Record<TraceCommand, CommandState>> = {
    newPickup: { disabled: p.stops.length >= 250 },
    undo: { disabled: !previous },
    guide: { pressed: !!current, label: current ? t('End tour', 'Encerrar guia') : kit.commands.guide.label },
    chooseInterface: { label: active.name },
    summarySettings: { hidden: page !== 'overview' },
    flows: { pressed: mode === 'flows' },
    points: { pressed: mode === 'points' },
    vehicles: { pressed: mode === 'routes' },
    short: { pressed: optimize },
    base: { pressed: !optimize },
    sites: { pressed: site === 'all' },
    cooperative: { pressed: site === 'cooperative' },
    ecoponto: { pressed: site === 'ecoponto' },
    all: { pressed: scope === 'all' },
    open: { pressed: scope === 'open' },
    done: { pressed: scope === 'done' },
    bale: { pressed: load === 'paper' },
    bottles: { pressed: load === 'glass' },
    cartons: { pressed: load === 'cardboard' },
    plastics: { pressed: load === 'plastic' },
    paper: { pressed: choice === 'paper' },
    plastic: { pressed: choice === 'plastic' },
    glass: { pressed: choice === 'glass' },
    metal: { pressed: choice === 'metal' },
  }
  function run(id: TraceCommand) {
    switch (id) {
      case 'chooseInterface':
        return showChooser(true)
      case 'summarySettings':
        return showSettings('')
      case 'language':
        return changeLanguage(lang === 'pt' ? 'en' : 'pt')
      case 'reset':
        return open({ kind: 'reset' })
      case 'guide':
        return step(current ? -1 : 0)
      case 'undo':
        if (previous) {
          update(previous)
          setPrevious(null)
          notify(t('Last edit undone.', 'Alteração desfeita.'))
        }
        return
      case 'newPickup':
        return open({ kind: 'new' })
      case 'weigh':
        return go('pickups')
      case 'import':
        go('evidence')
        return open({ kind: 'import' })
      case 'bale':
      case 'bottles':
      case 'cartons':
      case 'plastics':
        go('trail')
        return changeLoad(({ bale: 'paper', bottles: 'glass', cartons: 'cardboard', plastics: 'plastic' } as const)[id])
      case 'trail':
      case 'market':
      case 'evidence':
      case 'routes':
      case 'report':
      case 'atlas':
        return go(id)
      case 'sources':
        return showAbout(true)
      case 'flows':
      case 'points':
      case 'vehicles':
        go('overview')
        return setMode(id === 'vehicles' ? 'routes' : id)
      case 'short':
      case 'base':
        go('routes')
        return opt(id === 'short')
      case 'all':
      case 'done':
      case 'open':
        go('evidence')
        return setScope(id)
      case 'paper':
      case 'plastic':
      case 'glass':
      case 'metal':
        go('market')
        return choose(id)
      case 'ecoponto':
      case 'cooperative':
      case 'sites':
        go('atlas')
        return setSite(id === 'sites' ? 'all' : id)
      case 'routeCsv':
        return saveRoute(p, optimize)
      case 'print':
        go('report')
        requestAnimationFrame(() => window.print())
        return
      case 'publicCsv':
        return downloadText(publicCsv(p), 'trace-summary-demo.csv', 'text/csv')
      case 'ledger':
        return downloadText(ledgerCsv(p), 'trace-ledger-demo.csv', 'text/csv')
      case 'project':
        return downloadText(JSON.stringify(p, null, 2), 'trace-project-demo.json', 'application/json')
    }
  }
  const projectStatus = t('Demo data', 'Dados simulados') + ' · ' + (isTrail ? 'Nov 2026' : date(p.date))
  const projectInfo = (
    <div className="lp-project-field max-md:!w-40">
      <h1>Trace</h1>
      <span className="truncate text-sm font-medium">{isTrail ? 'Porto Alegre' : p.cooperative.name}</span>
      <span className="truncate text-xs text-muted-foreground">
        {isTrail ? projectStatus : 'São Paulo · ' + date(p.date)}
      </span>
    </div>
  )
  const backTo = TRACE_DEPLOYMENT.back
  const backClass = 'inline-flex size-7 shrink-0 items-center justify-center rounded-md hover:bg-accent'
  const backLabel = backTo === '/dev' ? t('PGMaps Dev Library', 'Biblioteca PGMaps') : t('Back', 'Voltar')
  const back = !backTo ? null : backTo.startsWith('/') ? (
    <Link to={backTo} className={backClass} aria-label={backLabel}>
      <ArrowLeft size={16} />
    </Link>
  ) : (
    <a href={backTo} className={backClass} aria-label={backLabel}>
      <ArrowLeft size={16} />
    </a>
  )
  const notice = message && !dialog ? { text: message, tone: 'info' as const, dismiss: () => notify('') } : null
  const tools = toolbar && (
    <WorkspaceTools<TraceCommand, 'projectInfo'>
      key={active.id}
      toolbar={toolbar}
      groupName={tabs[page]}
      onGroupChange={(label) => {
        const next = sections.find((s) => tabs[s] === label)
        if (next) {
          go(next)
          minimize(false)
        }
      }}
      onReorderTabs={(labels) => reorderTabs(labels)}
      folded
      onToggleFold={() => minimize(!minimized)}
      minimized={ribbon && minimized}
      onToggleMinimized={() => minimize(!minimized)}
      editorsAvailable={false}
      disabled={false}
      onCommand={run}
      states={states}
      notice={notice}
      widgets={{ projectInfo }}
      leading={ribbon && back}
      narrowMenu={ribbon ? ['chooseInterface', 'guide', 'sources', 'reset', 'language'] : undefined}
      narrowMenuExtras={ribbon ? themeItems : undefined}
      switcher={
        ribbon && (
          <>
            <CommandButton
              id="language"
              surface="toolbar"
              presentation={{
                captionFrom: 'lg',
                className: 'hidden md:flex',
                ariaLabel: kit.commands.language.label,
                shortLabel: lang === 'pt' ? 'EN' : 'PT',
              }}
              onRun={run}
            />
            <CommandButton
              id="sources"
              surface="toolbar"
              presentation={{ className: 'hidden md:flex', ariaLabel: kit.commands.sources.label }}
              onRun={run}
            />
            <CommandButton
              id="chooseInterface"
              surface="header"
              state={states.chooseInterface}
              presentation={{ captionFrom: 'lg', ariaLabel: kit.commands.chooseInterface.label }}
              onRun={run}
            />
            <ThemeModeButton />
          </>
        )
      }
    />
  )
  return (
    <div
      {...workspaceFrameProps(active)}
      lang={lang === 'pt' ? 'pt-BR' : 'en'}
      className="lp-workspace tr-theme relative flex h-full min-h-0 flex-col gap-2 overflow-hidden bg-muted/20 py-3"
      data-testid="trace-workspace"
    >
      {ribbon ? (
        tools
      ) : (
        <WorkspaceHeader<TraceCommand, 'projectInfo'>
          brand={kit.brand.compact}
          heading={
            <div className="flex items-center gap-2">
              {back}
              {isTrail ? 'Porto Alegre' : 'Horizonte · São Paulo'}
            </div>
          }
          status={projectStatus}
          notice={notice}
          projectInfo={projectInfo}
          tools={['undo', 'reset', 'summarySettings', 'guide', 'sources', 'language', 'chooseInterface']}
          widgets={{ projectInfo }}
          states={states}
          presentations={{
            chooseInterface: { captionFrom: 'always', ariaLabel: kit.commands.chooseInterface.label },
            guide: { captionFrom: 'lg' },
            language: { captionFrom: 'lg' },
          }}
          help={<ThemeModeButton />}
          onCommand={run}
        />
      )}
      <div className={ribbon ? 'contents' : 'lp-guided-frame'}>
        {!ribbon && tools}
        <RibbonPaneHost.Provider value={{ slot, docked, onDockChange: setDocked }}>
          <RibbonPaneColumns
            docked={docked}
            viewsLabel={t('Trace views', 'Painéis do Trace')}
            storageKey="pgmaps-trace-tasks"
            slotRef={setSlot}
          >
            <div className="tr-content flex min-h-0 min-w-0 flex-1 flex-col gap-2">
              {temporary && (
                <p role="alert" className="tr-alert tr-noprint">
                  {t(
                    'Storage unavailable. Export before closing this tab.',
                    'Armazenamento indisponível. Exporte antes de fechar a aba.',
                  )}
                </p>
              )}
              {current && (
                <section className="tr-tour tr-noprint">
                  <div>
                    <strong>
                      {tour + 1} / {steps.length} · {current.title}
                    </strong>
                    <p>{current.text}</p>
                  </div>
                  <div className="tr-inline">
                    {current.page === 'pickups' && demoStop && (
                      <Button
                        size="sm"
                        className="tr-action"
                        onClick={() => {
                          if (demoBatch) open({ kind: 'batch', batch: demoBatch })
                          else if (!demoStop.claimed) update(setClaim(p, demoStop.id, true))
                          else open({ kind: 'pickup', stop: demoStop })
                        }}
                      >
                        {demoBatch
                          ? t('View receipt', 'Ver registro')
                          : demoStop.claimed
                            ? t('Weigh in', 'Pesar')
                            : t('Claim', 'Assumir')}{' '}
                        · {demoStop.name}
                      </Button>
                    )}
                    {tour > 0 && (
                      <button className="tr-icon" aria-label={t('Previous', 'Voltar')} onClick={() => step(tour - 1)}>
                        <ArrowLeft />
                      </button>
                    )}
                    <Button variant="outline" size="sm" onClick={() => step(tour + 1)}>
                      {tour === steps.length - 1 ? t('Finish', 'Finalizar') : t('Next', 'Avançar')}
                      <ArrowRight />
                    </Button>
                    <button className="tr-icon" onClick={() => step(-1)} aria-label={t('End tour', 'Encerrar guia')}>
                      <X />
                    </button>
                  </div>
                </section>
              )}

              <div
                className={
                  page === 'overview' ? 'contents' : 'tr-page flex min-h-0 flex-1 flex-col gap-3 overflow-auto'
                }
                ref={main}
              >
                {page === 'trail' ? (
                  <LoadTrail id={load} change={changeLoad} back={() => go('evidence')} />
                ) : !Page ? (
                  <Overview
                    {...actions}
                    summary={summary}
                    metrics={metrics}
                    title={title}
                    settings={(key) => showSettings(key ?? '')}
                  />
                ) : (
                  <Page key={page === 'market' ? choice : page} {...actions} />
                )}
              </div>
              <footer className="tr-foot tr-noprint">
                <span>Trace · DDC North</span>
                <span>
                  {isTrail
                    ? t(
                        'Porto Alegre · Simulated replay · No live tracking',
                        'Porto Alegre · Simulação sem rastreamento ao vivo',
                      )
                    : page === 'atlas'
                      ? 'GeoSampa · CC BY-SA 4.0'
                      : t(
                          'São Paulo · Demo data · No government submissions',
                          'São Paulo · Dados simulados · Sem envio ao governo',
                        )}
                </span>
              </footer>
            </div>
          </RibbonPaneColumns>
        </RibbonPaneHost.Provider>
      </div>
      {settings !== null && (
        <DialogShell size="md" title={title} onClose={() => showSettings(null)}>
          <MetricSummarySettings title={title} metrics={metrics} controls={summary} selected={settings} />
        </DialogShell>
      )}
      {chooser && (
        <InterfaceChooser
          layouts={layouts}
          current={active}
          onCancel={() => showChooser(false)}
          onChoose={(l) => {
            preferences.storeInterface(l.id)
            setLayout(l.id)
            showChooser(false)
            minimize(false)
          }}
        />
      )}
      {about && <SourcesDialog go={go} open={open} close={() => showAbout(false)} />}
      {dialog && <TraceDialog {...actions} dialog={dialog} close={() => open(null)} notify={notify} />}
    </div>
  )
}
