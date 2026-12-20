import { lazy, Suspense, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Atom, type AsyncResult } from 'effect/reactivity'
import { CalendarDays, Factory, Layers, Library, Mountain, Trees } from 'lucide-react'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TabBar } from '@/components/ui/tab-bar'
import { ExternalLink } from '@/components/ui/text-button'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead } from '@/lib/state/web/hooks'
import {
  changeSelection,
  readSelection,
  sections,
  type Panel,
  type Selection,
  type Site,
} from './dev-forestry-fresh/navigation'
import { examples } from './dev-forestry-fresh/state/web'
import { TreeReplay } from './dev-forestry-fresh/trees/TreeReplay'

const Terrain = lazy(() => import('./dev-forestry-fresh/terrain/Terrain').then((m) => ({ default: m.Terrain })))
const Mills = lazy(() => import('./dev-forestry-fresh/regional/Mills').then((m) => ({ default: m.Mills })))
const Crews = lazy(() => import('./dev-forestry-fresh/regional/Crews').then((m) => ({ default: m.Crews })))
const History = lazy(() => import('./dev-forestry-fresh/history/History').then((m) => ({ default: m.History })))
const Projects = lazy(() => import('./dev-forestry-fresh/Projects'))

const title = 'FRESH harvest lab'
const icons = {
  trees: Trees,
  terrain: Mountain,
  crews: CalendarDays,
  mills: Factory,
  history: Layers,
  projects: Library,
}
const panels = (Object.keys(sections) as Panel[]).map((value) => ({
  value,
  label: sections[value],
  icon: icons[value],
}))
const sites = [
  { value: 'q', label: 'Quesnel' },
  { value: 'pg', label: 'Prince George' },
] as const
const loading = <InlineAlert loading>Loading example…</InlineAlert>

function Example<A, E>({
  read,
  children,
}: {
  read: Atom.Atom<AsyncResult.AsyncResult<A, E>>
  children: (data: A) => ReactNode
}) {
  const { data, error, loading: pending, retry } = useRead(read)
  if (data !== undefined) return children(data)
  if (pending) return loading
  return (
    <InlineAlert tone="error" title="Could not load this example">
      <p className="mb-2 break-words">{error}</p>
      <Button size="xs" variant="outline" onClick={retry}>
        Try again
      </Button>
    </InlineAlert>
  )
}

type PickExample = (change: Partial<Selection>) => void

function ExamplePanel({ selection, select }: { selection: Selection; select: PickExample }) {
  const { view, site, rule, landing } = selection
  switch (view) {
    case 'trees':
      return (
        <Example read={examples[site]}>
          {(data) => (
            <TreeReplay
              key={site}
              data={data}
              site={site}
              rule={rule}
              landing={landing}
              onRule={(rule) => select({ rule })}
              onLanding={(landing) => select({ landing })}
              onTerrain={() => select({ view: 'terrain' })}
            />
          )}
        </Example>
      )
    case 'terrain':
      if (site === 'pg')
        return (
          <InlineAlert title="The woodlot sample has no ground surface">
            <p className="mb-2">
              W1548-24 uses flat travel. The Quesnel experiment pairs the same three landing choices with a measured 1 m
              elevation grid.
            </p>
            <Button size="sm" onClick={() => select({ site: 'q' })}>
              Inspect Quesnel terrain
            </Button>
          </InlineAlert>
        )
      return (
        <Example read={examples.terrain}>
          {(data) => (
            <Terrain
              data={data}
              landing={landing}
              onLanding={(landing) => select({ landing })}
              onReplay={() => select({ view: 'trees', rule: 'all' })}
            />
          )}
        </Example>
      )
    case 'crews':
      return <Example read={examples.crews}>{(data) => <Crews key={site} site={site} data={data} />}</Example>
    case 'mills':
      return <Example read={examples.mills}>{(data) => <Mills key={site} site={site} data={data} />}</Example>
    case 'history':
      return <Example read={examples.history}>{(data) => <History site={site} data={data} />}</Example>
    case 'projects':
      return (
        <Example read={examples.projects}>
          {(data) => (
            <Projects
              data={data}
              onOpen={(view, area) => select({ view, site: view === 'terrain' ? 'q' : (area ?? site) })}
            />
          )}
        </Example>
      )
  }
}

function Context({ view, site }: Selection) {
  if (view === 'projects') return null
  const q = site === 'q'
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-muted-foreground">
      {view === 'trees' ? (
        <>
          <p>
            {q
              ? '2024 LiDAR · 103 mapped peaks in seven cells around H024 · 0.28 ha'
              : 'Woodlot W1548-24 · 120 synthetic stems · Prince George TSA'}
          </p>
          {q ? (
            <Button variant="outline" size="xs" asChild>
              <Link to="/dev/lidar/forsite/?example=search&site=quesnel">Open LiDAR inventory</Link>
            </Button>
          ) : (
            <ExternalLink href="https://github.com/UBC-FRESH/fresh-woodlots/tree/2da0332e5006b81a16bac3fd3a08586e6cb796d9/treelab_cases/w1548-24">
              Woodlot source
            </ExternalLink>
          )}
        </>
      ) : view === 'terrain' ? (
        <p>
          {q
            ? 'Quesnel · All 103 peaks · Compare the same landings with and without ground elevations.'
            : 'Prince George · Synthetic woodlot'}
        </p>
      ) : view === 'history' ? (
        <p>Historical context · 10 km windows around the two replay sites</p>
      ) : (
        <p>
          {q ? 'Quesnel TSA 26' : 'Prince George TSA 24'} · Regional planning examples use separate inputs from the
          individual trees.
        </p>
      )}
    </div>
  )
}

function Lab() {
  const [params, setParams] = useSearchParams()
  const selection = readSelection(params)
  const { site, view } = selection
  // BrowserRouter transitions can still be rendering when a second control
  // is pressed. Merge with the current address to keep the last landing.
  const select: PickExample = (patch) =>
    setParams(changeSelection(new URLSearchParams(window.location.search), patch), {
      replace: !patch.view && !patch.site,
      preventScrollReset: true,
    })
  useDocumentTitle(title + ' · PGMaps')
  return (
    <div className="min-h-full bg-gradient-to-b from-background to-muted/25">
      <div className="mx-auto max-w-screen-xl pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] md:pt-6">
        <ToolPageHeader
          title={title}
          back={<ForestryBackLink variant="text" />}
          description="Replay recorded harvests, compare landing choices and explore regional scenarios from UBC FRESH."
          aside={
            view === 'projects' ? (
              <ExternalLink href="https://github.com/UBC-FRESH">UBC FRESH on GitHub</ExternalLink>
            ) : (
              <SegmentedControl<Site>
                label="Example area"
                value={site}
                onChange={(site) => select({ site })}
                options={sites}
                variant="solid"
              />
            )
          }
        />
        <TabBar<Panel>
          idPrefix="fresh"
          className="hidden lg:flex"
          label="Harvest lab views"
          options={panels}
          value={view}
          onChange={(view) => select({ view })}
          variant="underline"
        />
        <SelectField
          label="Harvest lab view"
          hideLabel
          fieldClassName="lg:hidden"
          value={view}
          onChange={(event) => select({ view: event.target.value as Panel })}
        >
          {panels.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </SelectField>
        <div className="mt-4 space-y-4" role="tabpanel" id={'fresh-panel-' + view} aria-label={sections[view]}>
          <Context {...selection} />
          <Suspense fallback={loading}>
            <ExamplePanel selection={selection} select={select} />
          </Suspense>
        </div>
        <footer className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-3 text-xs text-muted-foreground">
          <span>Research examples · December 2026 · Simulations are for comparison only.</span>
          <ExternalLink href="https://github.com/UBC-FRESH/fhops/tree/5b7ad285700313ea49eeb16e848b3cbebb8761c1">
            FHOPS 1.2.1
          </ExternalLink>
          <ExternalLink href="https://github.com/UBC-FRESH/fresh-tsa-portal/tree/e12f6950f47a4488b0617185ddd8c9ea8572bb13">
            TSA portal
          </ExternalLink>
          <ExternalLink href="https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc">
            Open Government Licence – BC
          </ExternalLink>
        </footer>
      </div>
    </div>
  )
}

export default function DevForestryFresh() {
  return (
    <ToolState>
      <Lab />
    </ToolState>
  )
}
