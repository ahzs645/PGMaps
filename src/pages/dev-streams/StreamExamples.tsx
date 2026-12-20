import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowUpRight, Download, Layers, Library, MountainSnow, ScanLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { StyledSelect } from '@/components/ui/styled-select'
import { EngineeringTable } from '@/components/ui/engineering-table'
import { TableFrame } from '@/components/ui/table-frame'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import overlapReport from './reports/Stream-overlap.pdf?url'
import planReport from './reports/DK045-riparian.pdf?url'
import passageReport from './reports/Watershed-screening.pdf?url'
import grahamReport from './reports/graham-road-review.pdf?url'
import atlasReport from './reports/watershed-review.pdf?url'
import fieldData from './reports/Stream-evidence.zip?url'
import { downloadText } from '@/lib/download'
import { type Graphics, useAsset, planUrl, roadUrl } from './data'
import { LidarMap, PlanMap, type View } from './EvidenceMap'
import type { ExampleName } from '../dev-forestry-roads/roadExample'
import graphics from './data/graphics.json.gz?url'
import catalogue from './data/references.json.gz?url'
import './streams.css'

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
    <div role="group" aria-label={label} className="choices">
      {items.map((k) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => change(k)}>
          {k}
        </button>
      ))}
    </div>
  )
}
function OpenRoad({ name, road, threshold = 1 }: { name: ExampleName; road: string; threshold?: number }) {
  const [error, setError] = useState(false)
  return (
    <div className="mt-4">
      <div className="flex gap-2">
        <Button className="flex-1 bg-teal-900 text-white hover:bg-teal-800" asChild>
          <Link to={roadUrl(name, road, threshold)}>
            Open in road design <ArrowUpRight size={16} />
          </Link>
        </Button>
        <Button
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
      <p className="mt-2 text-xs text-muted-foreground">
        Opens a temporary project. Use Terrain → Crossing checks to visit each station.
      </p>
    </div>
  )
}
const fmt = (n: number) => n.toFixed(1) + '%'
function Dk045({ g }: { g: Graphics }) {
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
  const show = (v: View) => {
    setMode(v)
    if (v === 'Difference' && focus === 'DK2') setFocus('DK1')
  }
  return (
    <>
      <div className="evidence-grid">
        <article className="stream-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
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
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={original} onChange={(e) => setOriginal(e.target.checked)} />
              Use first trace
            </label>
            {mode === 'Swipe'
              ? 'Drag the divider or use the arrow keys.'
              : mode === 'Difference'
                ? 'Red and blue lines show the traced stream groups.'
                : 'Sites in teal come from public lines.'}
            <a className="underline" target="_blank" rel="noreferrer" href={planUrl}>
              Forsite plan, 2010 ↗
            </a>
          </div>
        </article>
        <aside className="stream-card space-y-4 p-5">
          {isPublic ? (
            <>
              <p className="eyebrow">Freshwater Atlas comparison</p>
              <h2>Public lines miss both DK1 crossings</h2>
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
                      <tr key={id}>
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
              <div>
                <p className="eyebrow">
                  {original ? 'First' : 'Revised'} trace · {green ? 'green fill' : 'riparian zones'}
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <strong className="metric">{fmt(a.iou)}</strong>
                  <span>overlap</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Shared area divided by the union of the printed and traced areas.
                </p>
              </div>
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
              <p>
                <b>{a.bothHa.toFixed(2)} ha</b> shared · {a.missHa.toFixed(2)} ha missing · {a.extraHa.toFixed(2)} ha
                extra.
              </p>
              <p className="text-xs text-muted-foreground">
                {green
                  ? 'The shaded footprint and printed 2.8 ha WTRA disagree. Retain the discrepancy for field review.'
                  : 'The printed stipple is approximate. Varying the gap closure from 4 to 6 m gives ' +
                    fmt(version.areas[0].combined.iou) +
                    ' to ' +
                    fmt(version.areas[2].combined.iou) +
                    ' overlap.'}
              </p>
            </>
          )}
          <OpenRoad name={isPublic ? 'public' : 'dk045'} road={alignment} />
          {!isPublic && (
            <div className="text-xs text-muted-foreground">
              Road design uses the revised centreline and 30 m elevation context.
            </div>
          )}
        </aside>
      </div>
      <div className="notes">
        <article>
          <h3>01 · The bend below DK1</h3>
          <p>
            The first trace straightened part of S6 reach 2-R2. After tracing the bend, {g.after.ink['S5–S6'].within5}%
            of the visible blue stream ink falls within 5 m, up from {g.before.ink['S5–S6'].within5}%.
          </p>
          <button
            onClick={() => {
              setFocus('Bend')
              setMode('Swipe')
              setOriginal(false)
            }}
          >
            Inspect the bend →
          </button>
        </article>
        <article>
          <h3>02 · A pocket of green fill</h3>
          <p>
            The first outline cut across a 0.30 ha pocket. Following the visible orange line moves the trace to 3.80 ha.
            The printed table gives 2.8 ha. Verify which areas count toward retention.
          </p>
          <button
            onClick={() => {
              setGreen(true)
              setOriginal(true)
              setMode('Difference')
              setFocus('DK1')
            }}
          >
            Show the missing pocket →
          </button>
        </article>
        <article>
          <h3>03 · Symbols still missing</h3>
          <p>
            Road control points, ribbon instructions, block corners, contour labels, the WHA boundary and the small
            northern waterbody remain on the original sheet. The road model uses the public FSR and approximate traces.
          </p>
          <button
            onClick={() => {
              setMode('Swipe')
              setFocus('Block')
            }}
          >
            Inspect the full block →
          </button>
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
      <div className="evidence-grid">
        <article className="stream-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
            <Choice items={['North', 'Central', 'South']} label="Trial alignment" value={road} change={select} />
            <div className="flex items-center gap-2">
              <span className="text-xs">Upstream ha</span>
              <Choice items={['0.5', '1', '2', '5']} value={threshold} change={set} label="Catchment threshold" />
            </div>
          </div>
          <LidarMap g={g} run={run} />
        </article>
        <aside className="stream-card space-y-4 p-5">
          <p className="eyebrow">TFL52 · 7M · Block 5</p>
          <h2>Marvin Creek</h2>
          <p>
            {g.meta.areaHa.toFixed(2)} ha in the tenure record. All {g.meta.validBlockCells.toLocaleString('en-CA')}{' '}
            block cell centres have 1 m ground elevations. The 2024 LiDAR follows the 2007 harvest.
          </p>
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
          <p className="text-xs text-muted-foreground">
            Fast uses a {run.corridor.cellM.toFixed(2)} m corridor grid. Crop and Tile count contacts on the 1 m project
            grid and entire LiDAR tile. All three trial grades exceed the 12% design setting.
          </p>
          <div>
            <h3>
              {road} · {Math.round(run.length)} m
            </h3>
            <p className="mt-2">
              FWA at {run.mapped[0].chainage.toFixed(1)} m. Fast screen at{' '}
              {run.corridor.contacts.length
                ? run.corridor.contacts.map((c) => c.chainage.toFixed(1)).join(' and ') + ' m'
                : 'no stations'}
              .
            </p>
            <p className="mt-2 text-xs">
              Full tile · {run.tile.map((t) => t.chainage.toFixed(1) + ' m').join(' / ')}. Project crop below.
            </p>
            <ul className="mt-3 divide-y text-xs">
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
      <div className="notes">
        <article>
          <h3>One mapped stream</h3>
          <p>
            FWA 700847951 crosses each option. The area and rainfall estimate is {run.mapped[0].widthM?.toFixed(2)} m.
            The field-filled FWA width was withheld. Neither a flow line nor width alone establishes fish status.
          </p>
        </article>
        <article>
          <h3>Two independent site records</h3>
          <p>
            FISS site 37910 measured 0.66 m in 1998. Site 47805 measured 0.78 m in 1999. These are historical
            observations. Check current banks and fish access before adopting a class.
          </p>
        </article>
        <article>
          <h3>Review the candidate channels</h3>
          <p>
            At 172.8 m on South, the area rises from 2.42 ha on the crop to 5.10 ha on the tile. Both meet the grid
            edge. In Road design, use Check full terrain grid to run the crop. Verify channels in the field before
            pricing.
          </p>
          <a href={g.meta.source}>LiDARBC source tile ↗</a>
        </article>
      </div>
    </>
  )
}
const references = [
  ['Forsite · DK045', 'Page 2 · class and width table', planUrl + '#page=2'],
  [
    'Chartwell · HM50',
    'Page 7 · community watershed',
    'https://www.sccf.ca/_files/ugd/5b0e15_ae828ec0be914c07a44d6c7ad9af2a33.pdf#page=7',
  ],
  [
    'Chartwell · AN03',
    'Page 45 · S5, S6 and NCD',
    'https://www.sccf.ca/_files/ugd/5b0e15_5fe47cb134de471c8575977fd301d12f.pdf?index=true#page=45',
  ],
  [
    'Huu-ay-aht',
    'Page 36 · class transfer and verification',
    'https://huuayaht.org/wp-content/uploads/2020/11/Watershed-Renewal-Floodplains_2019.pdf#page=36',
  ],
]
function Catalogue() {
  const { data, error } = useAsset<string[][]>(catalogue)
  const [search, setSearch] = useState(''),
    [type, setType] = useState(''),
    [limit, show] = useState(20)
  const rows =
    data?.filter((r) => (!type || r[1] === type) && r.join(' ').toLowerCase().includes(search.trim().toLowerCase())) ??
    []
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {references.map(([title, desc, url]) => (
          <a className="stream-card p-4 hover:underline" href={url} target="_blank" rel="noreferrer" key={title}>
            <h3>{title} ↗</h3>
            <p>{desc}</p>
          </a>
        ))}
      </div>
      <article className="stream-card mt-4 p-5">
        <h2>Map reference index</h2>
        <p className="my-2">
          1,240 source entries across 15 map types. Methods describe the report as a whole. Each link opens the original
          source where available.
        </p>
        <div className="my-4 flex flex-wrap items-center gap-3">
          <input
            type="search"
            className="min-w-0 flex-1 rounded-md border bg-background px-3 py-2"
            aria-label="Search references"
            placeholder="Search consultants, places or methods"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              show(20)
            }}
          />
          <div>
            <StyledSelect
              aria-label="Map type"
              value={type}
              onChange={(e) => {
                setType(e.target.value)
                show(20)
              }}
            >
              <option value="">All map types</option>
              {[...new Set(data?.map((r) => r[1]))].sort().map((k) => (
                <option key={k}>{k}</option>
              ))}
            </StyledSelect>
          </div>
          <strong>{data ? rows.length + ' results' : error ? 'Index unavailable' : 'Loading…'}</strong>
        </div>
        {rows.slice(0, limit).map(([id, kind, subject, area, author, year, title, page, url, input, method]) => (
          <article key={id} className="border-t py-4">
            <div className="eyebrow">
              {kind} · {year}
            </div>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="mt-1 block font-semibold underline underline-offset-2"
            >
              {subject || title} ↗
            </a>
            <p>
              {author} · {area} {page && '· p. ' + page}
            </p>
            <details className="mt-1 text-xs text-muted-foreground">
              <summary className="cursor-pointer">{input || 'Source details'}</summary>
              <p>
                {title} · {method || 'Processing evidence unavailable.'}
              </p>
            </details>
          </article>
        ))}
        {limit < rows.length && (
          <Button variant="outline" onClick={() => show(limit + 20)}>
            Show 20 more
          </Button>
        )}
      </article>
    </>
  )
}
const downloads = [
  [
    'DK045 and Marvin Creek',
    'Read the overlap audit and compare crossings on three LiDAR road trials.',
    overlapReport,
    'PDF',
  ],
  ['BC watershed atlas', 'Review 15 map types and 173 checks against published results.', atlasReport, 'PDF'],
  [
    'DK045 riparian classes',
    'Inspect the first trace, reach classes, zone widths and public stream comparison.',
    planReport,
    'PDF',
  ],
  [
    'Fish passage near Prince George',
    'Compare trial pipes, field evidence and modelled channel widths.',
    passageReport,
    'PDF',
  ],
  ['Graham Lake drainage', 'Compare ground, road fill and a culvert on the same catchment.', grahamReport, 'PDF'],
  [
    'QGIS projects and tables',
    'Extract both projects, terrain, trial results and the full reference index together.',
    fieldData,
    'ZIP',
  ],
] as const
function Reports() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {downloads.map(([title, desc, url, format]) => (
        <a
          key={title}
          className="stream-card space-y-2 p-5 hover:underline"
          href={url}
          target="_blank"
          rel="noreferrer"
          download={format === 'ZIP' ? 'Stream-evidence.zip' : undefined}
        >
          <p className="eyebrow">{format} ↗</p>
          <h2>{title}</h2>
          <p>{desc}</p>
        </a>
      ))}
    </div>
  )
}
export default function StreamExamples() {
  useDocumentTitle('Stream evidence · PGMaps')
  const [params, navigate] = useSearchParams()
  const site = params.get('site')
  const { data, error } = useAsset<Graphics>(graphics)
  return (
    <main className="stream-examples">
      <div className="mx-auto max-w-[1420px] px-4 py-6 lg:px-9">
        <ToolPageHeader
          back={<ForestryBackLink variant="text" />}
          title="Stream evidence"
          description="Compare harvest plans, public streams and terrain before selecting a road."
        />
        <nav aria-label="Stream examples" className="flex flex-wrap gap-2">
          {(
            [
              ['dk045', 'DK045', ScanLine],
              ['marvin', 'Marvin Creek', MountainSnow],
              ['index', 'Reference index', Library],
              ['reports', 'Reports and GIS', Download],
            ] as const
          ).map(([k, title, Icon]) => (
            <Button
              key={k}
              variant={(site ?? 'dk045') === k ? 'default' : 'outline'}
              onClick={() => navigate({ site: k })}
            >
              <Icon size={16} />
              {title}
            </Button>
          ))}
        </nav>
        <div className="mt-5">
          {site === 'reports' ? (
            <Reports />
          ) : site === 'index' ? (
            <Catalogue />
          ) : data ? (
            site === 'marvin' ? (
              <Marvin g={data} />
            ) : (
              <Dk045 g={data} />
            )
          ) : (
            <p role="status">{error ? 'Could not load example layers. Reload to retry.' : 'Loading map evidence…'}</p>
          )}
        </div>
        <div className="stream-card mt-5 grid gap-5 p-5 md:grid-cols-[1fr_auto]">
          <div>
            <h3 className="flex items-center gap-2">
              <Layers size={17} />
              Prince George · pipe comparison
            </h3>
            <p className="mt-2">
              Try 1.2 m and 2.4 m pipes and an unresolved structure over the same public reach on 1 m terrain. The three
              alignments are hypothetical.
            </p>
          </div>
          <OpenRoad name="prince" road="" />
        </div>
        <div className="stream-card mt-3 grid gap-5 p-5 md:grid-cols-[1fr_auto]">
          <div>
            <h3 className="flex items-center gap-2">
              <Layers size={17} />
              Graham Lake · road drainage
            </h3>
            <p className="mt-2">
              Compare an illustrative road embankment with and without a culvert. The download includes the terrain.
            </p>
          </div>
          <OpenRoad name="graham" road="" />
        </div>
        <p className="mt-5 text-xs text-muted-foreground">
          Screening only. Horizontal centreline buffers require field verification. Sources include Forsite for BCTS,
          DataBC, FISS and LiDARBC under applicable terms. Contains information from BCFISHPASS under the{' '}
          <a className="underline" href="https://opendatacommons.org/licenses/odbl/1-0/">
            Open Database License
          </a>
          .
        </p>
      </div>
    </main>
  )
}
