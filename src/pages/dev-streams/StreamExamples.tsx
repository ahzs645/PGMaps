import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, ArrowUpRight, Download, Droplets, FileText, Library, MountainSnow, ScanLine } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { TabBar } from '@/components/ui/tab-bar'
import { TextButton, ExternalLink } from '@/components/ui/text-button'
import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { downloadText } from '@/lib/download'
import { type Graphics, useAsset, planUrl, roadUrl } from './data'
import { LidarMap, PlanMap, type View } from './EvidenceMap'
import type { ExampleName } from '../dev-forestry-roads/roadExample'
import graphics from './data/graphics.json.gz?url'
import { Catalogue, Reports } from './StreamLibrary'

const views = [
  { value: 'dk045', label: 'DK045', icon: ScanLine },
  { value: 'marvin', label: 'Marvin Creek', icon: MountainSnow },
  { value: 'index', label: 'Reference index', icon: Library },
  { value: 'reports', label: 'Reports and GIS', icon: FileText },
] as const
type Site = (typeof views)[number]['value']
const layout = 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_25rem]'
const mapCard = 'min-w-0 overflow-hidden rounded-lg border bg-card'
const sidebar = 'min-w-0 space-y-4 rounded-lg border bg-card p-4 text-sm'
const toolbar = 'flex flex-wrap items-center justify-between gap-2 border-b p-3'
const notes = 'mt-4 grid gap-3 md:grid-cols-3'
const note = 'flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-4 text-sm leading-5 text-muted-foreground'
const noteTitle = 'font-semibold text-foreground'
function Choice<T extends string>({
  items,
  value,
  change,
  label,
}: {
  items: readonly T[]
  value: T
  change: (v: T) => void
  label: string
}) {
  return (
    <SegmentedControl
      label={label}
      value={value}
      onChange={change}
      options={items.map((k) => ({ value: k, label: k }))}
      fullWidth={false}
      className="max-w-full flex-wrap"
    />
  )
}
function OpenRoad({ name, road, threshold = 1 }: { name: ExampleName; road: string; threshold?: number }) {
  const [error, setError] = useState(false)
  const trial = name === 'prince' || name === 'graham'
  return (
    <div className={trial ? 'mt-auto pt-3' : 'space-y-2 border-t pt-3'}>
      <div className="flex gap-2">
        <Button variant={trial ? 'outline' : 'default'} className="flex-1" asChild>
          <Link to={roadUrl(name, road, threshold)}>
            Open in road design <ArrowUpRight size={16} />
          </Link>
        </Button>
        <Button
          size="icon"
          variant="outline"
          aria-label="Download editable project"
          title="Download editable project"
          onClick={async () => {
            try {
              const { exampleText } = await import('../dev-forestry-roads/roadExample')
              const p = JSON.parse(await exampleText(name))
              if (road) p.activeAlignmentId = road
              if (name === 'marvin') p.drainage.settings.streamThresholdHa = threshold
              downloadText(JSON.stringify(p), name + '.road.json', 'application/json')
            } catch {
              setError(true)
            }
          }}
        >
          <Download size={16} />
        </Button>
      </div>
      {error && <p role="alert">Could not download this project.</p>}
      {!trial && (
        <p className="text-xs leading-5 text-muted-foreground">
          {name === 'dk045' ? 'Opens the revised trace with 30 m terrain. ' : ''}Find crossings under Terrain in the
          temporary project.
        </p>
      )}
    </div>
  )
}
const fmt = (n: number) => n.toFixed(1) + '%'
function Dk045({ g }: { g: Graphics }) {
  const plan = useRef<HTMLElement>(null)
  const [mode, setMode] = useState<View>('Swipe')
  const [focus, setFocus] = useState<'DK1' | 'DK2' | 'Bend' | 'Block'>('DK1')
  const [original, setOriginal] = useState(false)
  const [green, setGreen] = useState(false)
  const version = original ? g.before : g.after
  const areas = version.areas[1],
    measure = green ? 'retention' : 'combined',
    a = areas[measure]
  const alignment = focus === 'DK2' ? 'DK2' : 'DK1'
  const coverage = original ? g.originalCoverage : g.revisedCoverage
  const isPublic = mode === 'Public streams'
  function inspect(target: 'Bend' | 'DK1' | 'Block') {
    const pocket = target === 'DK1'
    setFocus(target)
    setMode(pocket ? 'Difference' : 'Swipe')
    setGreen(pocket)
    setOriginal(pocket)
    plan.current?.focus({ preventScroll: true })
    plan.current?.scrollIntoView({ block: 'start' })
  }
  const show = (v: View) => {
    setMode(v)
    if (v === 'Difference' && focus === 'DK2') setFocus('DK1')
  }
  return (
    <>
      <div className={layout}>
        <article
          ref={plan}
          tabIndex={-1}
          aria-label="DK045 plan comparison"
          className={mapCard + ' scroll-mt-16 focus-visible:outline-ring md:scroll-mt-3'}
        >
          <div className={toolbar}>
            <Choice items={['Swipe', 'Difference', 'Public streams']} change={show} value={mode} label="Comparison" />
            <Choice
              items={mode === 'Difference' ? ['DK1', 'Bend', 'Block'] : ['DK1', 'DK2', 'Bend', 'Block']}
              value={focus}
              change={setFocus}
              label="Plan extent"
            />
          </div>
          <PlanMap g={g} mode={mode} original={original} focus={focus} green={green} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground">
            <CheckboxField label="Use first trace" checked={original} onCheckedChange={setOriginal} />
            {mode === 'Swipe'
              ? 'Drag the divider or use the arrow keys.'
              : mode === 'Difference'
                ? 'Red and blue lines show the traced stream groups.'
                : 'Sites in teal come from public lines.'}
            <ExternalLink href={planUrl}>Forsite plan, 2010</ExternalLink>
          </div>
        </article>
        <aside className={sidebar}>
          {isPublic ? (
            <>
              <div>
                <p className="text-xs leading-5 text-muted-foreground">Freshwater Atlas (FWA)</p>
                <h2 className="mt-1 text-lg font-semibold tracking-tight">Public lines miss both DK1 crossings</h2>
              </div>
              <p>
                {coverage.near15}% of {coverage.length.toLocaleString('en-CA')} m of classified streams lies within 15 m
                of a public line. At 25 m the share rises to {coverage.near25}%.
              </p>
              <TableFrame label="Road crossing stations in metres">
                <EngineeringTable compact rowHeaders selectedTone="primary">
                  <thead>
                    <tr>
                      <th>Road</th>
                      <th>Plan</th>
                      <th>FWA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {['DK1', 'DK2'].map((id) => (
                      <tr key={id} aria-selected={id === alignment}>
                        <th scope="row">{id}</th>
                        {['dk045', 'public'].map((key) => (
                          <td key={key}>
                            {(original && key === 'dk045'
                              ? g.firstSites[id]
                              : g.checks.find((t) => t.road === id && t.example === key)!.mapped
                            )
                              .map((h) => h.chainage.toFixed(1))
                              .join(' / ') || 'None'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </EngineeringTable>
              </TableFrame>
              <p>
                Stations in metres use the {original ? 'first' : 'revised'} trace. On DK2, check both locations 44.3 m
                apart. FWA 72057030 has an estimated channel width of 0.93 m. Fish status is unresolved.
              </p>
            </>
          ) : (
            <>
              <div aria-live="polite">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">{green ? 'Green fill' : 'Riparian'} overlap</h2>
                  <Badge>{original ? 'First' : 'Revised'} trace</Badge>
                </div>
                <p className="my-1 text-3xl font-semibold tracking-tight tabular-nums">{fmt(a.iou)}</p>
                <p className="text-xs leading-5 text-muted-foreground">
                  Shared area as a percentage of the area covered by either outline.
                </p>
              </div>
              <StatGroup
                className="rounded-md bg-muted/50 py-3"
                aria-label="Area by match"
                items={[
                  { label: 'Shared', value: a.bothHa.toFixed(2) + ' ha' },
                  { label: 'Missing', value: a.missHa.toFixed(2) + ' ha' },
                  { label: 'Extra', value: a.extraHa.toFixed(2) + ' ha' },
                ]}
              />
              <TableFrame label="Overlap by zone">
                <EngineeringTable compact rowHeaders selectedTone="primary">
                  <thead>
                    <tr>
                      <th>Zone</th>
                      <th>First</th>
                      <th>Revised</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries({
                      reserve: 'Reserve',
                      management: 'Management',
                      combined: 'Combined',
                      retention: 'Green fill',
                    }).map(([k, label]) => (
                      <tr key={k} aria-selected={k === measure}>
                        <th scope="row">{label}</th>
                        <td>{fmt(g.before.areas[1][k].iou)}</td>
                        <td>{fmt(g.after.areas[1][k].iou)}</td>
                      </tr>
                    ))}
                  </tbody>
                </EngineeringTable>
              </TableFrame>
              <Choice
                items={['Riparian', 'Green fill']}
                value={green ? 'Green fill' : 'Riparian'}
                label="Difference layer"
                change={(k) => {
                  setGreen(k === 'Green fill')
                  show('Difference')
                  if (k === 'Green fill') setFocus('DK1')
                }}
              />
              <p className="text-xs leading-5 text-muted-foreground">
                {green
                  ? 'The shaded area differs from the 2.8 ha in the plan table. Verify the retention boundary in the field.'
                  : 'Joining printed dots across gaps of 4 to 6 m gives ' +
                    fmt(version.areas[0].combined.iou) +
                    ' to ' +
                    fmt(version.areas[2].combined.iou) +
                    ' overlap.'}
              </p>
            </>
          )}
          <OpenRoad name={isPublic ? 'public' : 'dk045'} road={alignment} />
        </aside>
      </div>
      <div className={notes}>
        <article className={note}>
          <h3 className={noteTitle}>The bend below DK1</h3>
          <p>
            The first trace straightened part of S6 reach 2-R2. After tracing the bend, {g.after.ink['S5–S6'].within5}%
            of the visible blue stream ink falls within 5 m, up from {g.before.ink['S5–S6'].within5}%.
          </p>
          <TextButton className="mt-auto self-start" onClick={() => inspect('Bend')}>
            Inspect the bend <ArrowRight className="size-3.5" aria-hidden="true" />
          </TextButton>
        </article>
        <article className={note}>
          <h3 className={noteTitle}>A pocket of green fill</h3>
          <p>
            The first outline cut across a 0.30 ha pocket. Following the visible orange line moves the trace to 3.80 ha.
            The printed table gives 2.8 ha. Verify which areas count toward retention.
          </p>
          <TextButton className="mt-auto self-start" onClick={() => inspect('DK1')}>
            Show the missing pocket <ArrowRight className="size-3.5" aria-hidden="true" />
          </TextButton>
        </article>
        <article className={note}>
          <h3 className={noteTitle}>Details on the original plan</h3>
          <p>
            Road control points, ribbon instructions, block corners, contour labels, the WHA boundary and the small
            northern waterbody remain on the original sheet. The road model uses the public FSR and approximate traces.
          </p>
          <TextButton className="mt-auto self-start" onClick={() => inspect('Block')}>
            Inspect the full block <ArrowRight className="size-3.5" aria-hidden="true" />
          </TextButton>
        </article>
      </div>
    </>
  )
}
function Marvin({ g }: { g: Graphics }) {
  const [road, select] = useState('Central')
  const [threshold, set] = useState('1')
  const rows = g.checks.filter((x) => x.example === 'marvin' && x.thresholdHa === Number(threshold))
  const run = rows.find((x) => x.road === road)!
  return (
    <>
      <div className={layout}>
        <article className={mapCard}>
          <div className={toolbar}>
            <Choice items={['North', 'Central', 'South']} label="Trial alignment" value={road} change={select} />
            <div className="flex items-center gap-2">
              <span className="text-xs">Upstream ha</span>
              <Choice items={['0.5', '1', '2', '5']} value={threshold} change={set} label="Catchment threshold" />
            </div>
          </div>
          <LidarMap g={g} run={run} />
        </article>
        <aside className={sidebar}>
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Marvin Creek</h2>
              <Badge>TFL52 · 7M · Block 5</Badge>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {g.meta.areaHa.toFixed(2)} ha in the tenure record. All {g.meta.validBlockCells.toLocaleString('en-CA')}{' '}
              block cell centres have 1 m ground elevations. The 2024 LiDAR follows the 2007 harvest.
            </p>
          </div>
          <TableFrame label="Crossings and grade by trial">
            <EngineeringTable compact rowHeaders selectedTone="primary">
              <thead>
                <tr>
                  <th>Trial</th>
                  <th>FWA</th>
                  <th>Fast</th>
                  <th>Crop</th>
                  <th>Tile</th>
                  <th>Grade</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr aria-selected={r.road === road} key={r.road}>
                    <th scope="row">{r.road}</th>
                    <td>{r.mapped.length}</td>
                    <td>{r.corridor.contacts.length}</td>
                    <td>{r.native.length}</td>
                    <td>{r.tile.length}</td>
                    <td>{fmt(r.maxGrade)}</td>
                  </tr>
                ))}
              </tbody>
            </EngineeringTable>
          </TableFrame>
          <p className="text-xs leading-5 text-muted-foreground">
            Fast uses a {run.corridor.cellM.toFixed(2)} m corridor grid. Crop and Tile count contacts on the 1 m project
            grid and entire LiDAR tile. All three trial grades exceed the 12% design setting.
          </p>
          <div aria-live="polite">
            <h3 className={noteTitle}>
              {road} alignment · {Math.round(run.length)} m
            </h3>
            <p className="mt-2">
              FWA at {run.mapped[0].chainage.toFixed(1)} m. Fast screen{' '}
              {run.corridor.contacts.length
                ? 'at ' + run.corridor.contacts.map((c) => c.chainage.toFixed(1)).join(' and ') + ' m'
                : 'found no crossings'}
              .
            </p>
            <p className="mt-2 text-xs">
              Full tile · {run.tile.map((t) => t.chainage.toFixed(1) + ' m').join(' / ') || 'No crossings'}.
            </p>
            <h4 className="mt-3 text-xs font-medium text-muted-foreground">Project crop</h4>
            {!run.native.length && <p className="mt-1 text-xs">No crossings at this threshold.</p>}
            <ul className="divide-y text-xs">
              {run.native.map((h, i) => (
                <li key={i} className="flex justify-between gap-2 py-2">
                  <b>{h.chainage.toFixed(1)} m</b>
                  <span>
                    {h.match === 'nearby' ? 'Near FWA' : h.match === 'ambiguous' ? 'Ambiguous overlap' : 'Terrain only'}
                    {h.limited ? ' · edge limited' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <OpenRoad name="marvin" road={road} threshold={Number(threshold)} />
        </aside>
      </div>
      <div className={notes}>
        <article className={note}>
          <h3 className={noteTitle}>One mapped stream</h3>
          <p>
            FWA 700847951 crosses each option. The area and rainfall estimate is {run.mapped[0].widthM?.toFixed(2)} m.
            The field-filled FWA width was withheld. Neither a flow line nor width alone establishes fish status.
          </p>
        </article>
        <article className={note}>
          <h3 className={noteTitle}>Two independent site records</h3>
          <p>
            FISS site 37910 measured 0.66 m in 1998. Site 47805 measured 0.78 m in 1999. These are historical
            observations. Check current banks and fish access before adopting a class.
          </p>
        </article>
        <article className={note}>
          <h3 className={noteTitle}>Review the candidate channels</h3>
          <p>
            At 172.8 m on South, the area rises from 2.42 ha on the crop to 5.10 ha on the tile. Both meet the grid
            edge. In Road design, use Check full terrain grid to run the crop. Verify channels in the field before
            pricing.
          </p>
          <ExternalLink className="mt-auto" href={g.meta.source}>
            LiDARBC source tile
          </ExternalLink>
        </article>
      </div>
    </>
  )
}

function Comparison({ site }: { site: 'dk045' | 'marvin' }) {
  const { data, error } = useAsset<Graphics>(graphics)
  if (!data)
    return (
      <ListState
        loading={!error}
        loadingLabel="Loading map evidence…"
        error={error ? 'Could not load example layers. Reload to try again.' : null}
      />
    )
  return site === 'marvin' ? <Marvin g={data} /> : <Dk045 g={data} />
}
const otherRoads = [
  {
    name: 'prince',
    title: 'Prince George · Pipe comparison',
    description:
      'Compare 1.2 m and 2.4 m pipes with an unresolved crossing on the same public stream, using 1 m terrain.',
  },
  {
    name: 'graham',
    title: 'Graham Lake · Road drainage',
    description:
      'Trace water across a proposed road embankment with and without a culvert. The editable project includes terrain.',
  },
] as const

function RoadTrials() {
  return (
    <section className="mt-6" aria-labelledby="road-trials">
      <h2 id="road-trials" className="text-base font-semibold">
        More road trials
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        These alignments are hypothetical. Download the project to keep an editable copy.
      </p>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        {otherRoads.map(({ name, title, description }) => (
          <article className="flex min-w-0 flex-col rounded-lg border bg-card p-4" key={name}>
            <h3 className="text-sm font-semibold">{title}</h3>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">{description}</p>
            <OpenRoad name={name} road="" />
          </article>
        ))}
      </div>
    </section>
  )
}

export default function StreamExamples() {
  useDocumentTitle('Stream evidence · PGMaps')
  const [params, navigate] = useSearchParams()
  const site = views.find((v) => v.value === params.get('site'))?.value ?? 'dk045'
  return (
    <main className="stream-examples min-h-full bg-gradient-to-b from-background to-muted/25">
      <div className="mx-auto max-w-7xl pgmaps-toolbar-inset pb-8 pt-[var(--pgmaps-toolbar-top)] md:pt-6">
        <ToolPageHeader
          back={<ForestryBackLink variant="text" />}
          className="theme-tint-emerald"
          eyebrow="Watershed analysis"
          eyebrowIcon={Droplets}
          eyebrowClassName="text-emerald-700 dark:text-emerald-400"
          title="Stream evidence"
          description="Compare harvest plans, public streams and LiDAR to find crossings before choosing a road alignment."
          aside={
            <Badge tone="warning" size="sm" variant="outline">
              Screening only
            </Badge>
          }
        />
        <TabBar<Site>
          value={site}
          options={views}
          onChange={(site) => navigate({ site })}
          label="Stream examples"
          idPrefix="streams"
          stretch
          className="mb-4 grid grid-cols-2 sm:flex sm:max-w-2xl"
        />
        {views.map(({ value }) => (
          <div
            role="tabpanel"
            key={value}
            hidden={site !== value}
            id={'streams-panel-' + value}
            aria-labelledby={'streams-tab-' + value}
          >
            {site === value &&
              (site === 'index' ? <Catalogue /> : site === 'reports' ? <Reports /> : <Comparison site={site} />)}
          </div>
        ))}
        <RoadTrials />
        <footer className="mt-5 border-t pt-4 text-xs leading-5 text-muted-foreground">
          Verify stream classes and horizontal centreline buffers in the field. Sources include Forsite for BCTS,
          DataBC, FISS and LiDARBC. Contains information from BCFISHPASS under the{' '}
          <ExternalLink href="https://opendatacommons.org/licenses/odbl/1-0/">Open Database License</ExternalLink>.
        </footer>
      </div>
    </main>
  )
}
