import { SectionChart } from './Charts'
import { useMemo, useState } from 'react'
import { ReadoutGrid } from '@/components/ui/readout-grid'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { NumberField, SelectField } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { ValueHistogram } from '@/components/ui/value-histogram'
import { DataTable } from '@/components/ui/table-frame'
import { histogram } from '@/lib/histogram'
import { treeVolume } from '@/lib/forestry/timberVolume/taper/treeVolume'
import { speciesLabel } from './model'
import type { Inventory, Tree } from './inventory'
import { metrics, overview, stockTotals, productRows, sum, treeRow, type Row } from './reports'
import type { profile } from './terrain'

export const fmt = (v: number | null | undefined, n = 2) =>
  v == null || !Number.isFinite(v) ? '—' : v.toLocaleString('en-CA', { maximumFractionDigits: n })
// Read from the same completed run as the reports and exports, including on
// a direct link to a test. No reference totals are baked into the examples.
export function scenarioResult({ cells, settings, stands }: Inventory, lesson: string) {
  switch (lesson) {
    case 'winter':
      return (
        fmt(settings.closure) +
        '% closure · ' +
        fmt(sum(cells, (c) => (c.winter === 'Both' ? c.total : 0))) +
        ' ha pass both screens'
      )
    case 'inventory':
      return fmt(cells.length, 0) + (settings.squares ? ' square' : ' hexagonal') + ' cells including edges'
    case 'trees':
      return (
        fmt(settings.sigma) +
        ' m smoothing · ' +
        fmt(
          sum(cells, (c) => c.trees.length),
          0,
        ) +
        ' crowns'
      )
    case 'bucking':
    case 'products': {
      const cuts = cells.flatMap((c) => c.trees).filter((t) => t.cut)
      if (!cuts.length) return 'No supported log schedule for these crowns'
      return (
        fmt(
          sum(cuts, (t) => t.cut!.logs.length),
          0,
        ) +
        ' mapped logs · CAD ' +
        fmt(
          sum(cuts, (t) => t.cut!.cad),
          0,
        ) +
        ' gross'
      )
    }
    case 'stands':
      return fmt(settings.maxStand) + ' ha maximum · ' + stands.length + ' proposed stands'
    case 'carbon':
      return fmt(settings.carbon * 100) + '% carbon · ' + fmt(stockTotals(cells).hybrid?.carbon, 1) + ' t C hybrid'
  }
}
function scheduleValue(v: Row[string]) {
  return typeof v === 'number' ? fmt(v, 3) : v || '—'
}
function Schedule({ rows, title }: { rows: Row[]; title: string }) {
  if (!rows.length) return <p className="text-xs">No supported records in this selection.</p>
  return (
    <DataTable<Row>
      compact
      label={title}
      csvFileName={title}
      maxHeight="max-h-80"
      rowKey={(_, i) => i}
      rows={rows}
      columns={Object.keys(rows[0]).map((key) => ({
        key,
        label: key,
        value: (r) => r[key],
        render: (r) => scheduleValue(r[key]),
      }))}
    />
  )
}
export function Readouts({ row }: { row: Row }) {
  return (
    <ReadoutGrid
      minColumnWidth="8rem"
      items={Object.entries(row).map(([label, v]) => ({ label, value: scheduleValue(v) }))}
    />
  )
}
function Stem({ t }: { t: Tree }) {
  const curve: Row[] = []
  if (t.cut)
    treeVolume({ species: t.species, bec: t.zone, dbhCm: t.dbh, heightM: t.h }, (h, dib) => {
      if (Math.round(h * 10) % 10 === 0) curve.push({ 'Height m': h, 'Inside bark cm': dib })
    })
  return (
    <>
      <Readouts row={treeRow(t)} />
      {t.extrapolated && (
        <InlineAlert tone="info">Height or crown area falls outside the fitted diameter range.</InlineAlert>
      )}
      {t.cut ? (
        <>
          <p className="text-xs font-medium">Bucking plan</p>
          <Schedule rows={t.cut.logs} title="Tree cuts" />
          <p className="text-xs font-medium">Stem taper</p>
          <SectionChart
            points={curve.map((r) => [Number(r['Height m']), Number(r['Inside bark cm'])])}
            cuts={t.cut.logs.map((l) => l.fromM + l.lengthM)}
            xTitle="Height m"
            xNote="orange marks paid log ends"
            yTitle="Inside bark diameter · cm"
          />
          <Schedule rows={curve} title="Stem taper" />
        </>
      ) : (
        <p className="text-xs">A supported species and BEC zone are needed for taper.</p>
      )}
    </>
  )
}
export function RouteStats({
  route,
  width,
  setWidth,
}: {
  route: ReturnType<typeof profile>
  width: number
  setWidth: (n: number) => void
}) {
  return (
    <>
      <NumberField label="Corridor width · m" min={0} value={width} onValueChange={(n) => setWidth(Math.max(0, n))} />
      <Readouts
        row={{
          'Horizontal m': route.distance,
          'Nominal footprint ha': route.nominalHa,
          'Slope length m': route.rows.slice(1).every((r) => r.length != null)
            ? sum(route.rows, (r) => r.length ?? 0)
            : null,
        }}
      />
      <SectionChart
        points={route.rows.map((r) => [r.station, r.elevation ?? null] as const)}
        xTitle="Station · m"
        yTitle="Ground elevation · m"
      />
      <Schedule title="Route profile" rows={route.rows} />
      <p className="text-xs">
        Stations every 20 m and at vertices. Grade is signed percent. Nominal area is width × length before clipping or
        overlap removal.
      </p>
    </>
  )
}
export function StockReadout({ data, id, clear }: { data: Inventory; id: string; clear: () => void }) {
  const { peak, stock } = useMemo(() => {
    const cells = id
      ? data.cells.filter((c) => c.id === id || c.stand === id || c.trees.some((t) => t.key === id))
      : data.cells
    return { peak: id ? cells[0]?.trees.find((t) => t.key === id) : undefined, stock: stockTotals(cells) }
  }, [data, id])
  return (
    <div className="space-y-1 rounded-md border p-2 text-xs tabular-nums" aria-live="polite">
      <div className="flex items-center justify-between gap-1 font-medium">
        {id || 'Whole property'}
        {id && (
          <Button size="sm" variant="ghost" onClick={clear}>
            Clear selection
          </Button>
        )}
      </div>
      {peak ? (
        <>
          <p>
            {fmt(peak.h)} m tall · {fmt(peak.dbh)} cm DBH
          </p>
          <p>
            {fmt(peak.mass?.biomass)} kg dry · {fmt(peak.mass?.carbon)} kg C
          </p>
          <p>
            Cell {peak.cell} · {fmt(stock.hybrid ? stock.hybrid.carbon / stock.modelHa : null)} t C/ha hybrid
          </p>
        </>
      ) : (
        <Readouts
          row={{
            'Dots · dry t': stock.mapped?.biomass ?? null,
            'Dots · t C': stock.mapped?.carbon ?? null,
            'Hybrid · dry t': stock.hybrid?.biomass ?? null,
            'Hybrid · t C': stock.hybrid?.carbon ?? null,
          }}
        />
      )}
    </div>
  )
}
export function Results({
  data,
  id,
  pick,
  stockMap,
  initialReport,
}: {
  data: Inventory
  id: string
  pick: (id: string) => void
  initialReport?: string
  stockMap: boolean
}) {
  const [report, setReport] = useState({ stockMap, view: initialReport ?? (stockMap ? 'mass' : 'summary') })
  if (report.stockMap !== stockMap) setReport({ stockMap, view: stockMap ? 'mass' : 'summary' })
  const view = report.view
  const [cost, setCost] = useState(0)
  const scope = useMemo(() => {
    const group = data.stands.find((g) => g.id === id)
    const cell = data.cells.find((c) => c.id === id || c.trees.some((t) => t.key === id))
    const cells = group ? data.cells.filter((c) => c.stand === id) : cell ? [cell] : data.cells
    const o = overview(cells)
    const tree = o.trees.find((t) => t.key === id)
    const keys = new Set(cells.map((c) => c.id))
    const recon = data.reconstructed.filter((r) => keys.has(r.cell))
    return { cells, o, tree, group, cell, summary: group ? group.summary : cell ? cell.summary : data.property, recon }
  }, [data, id])
  const { cells, o, cell, summary, tree, recon } = scope
  const v = cell?.vri,
    m = summary?.values
  const title = tree ? tree.key + ' · ' + cell?.id : id || 'Whole property'
  return (
    <>
      <SidebarSection title={title} subtitle={fmt(o.total, 4) + ' ha · ' + cells.length + ' cells'}>
        <div className="space-y-3">
          {id && (
            <div className="flex flex-wrap gap-1">
              <Button variant="outline" size="sm" onClick={() => pick('')}>
                Whole property
              </Button>
              {cell?.stand && (
                <Button size="sm" variant="outline" onClick={() => pick(cell.stand)}>
                  Stand {cell.stand}
                </Button>
              )}
              {tree && (
                <Button size="sm" variant="outline" onClick={() => pick(tree.cell)}>
                  Cell {tree.cell}
                </Button>
              )}
            </div>
          )}
          {tree ? (
            <>
              <p className="text-xs">
                Mass uses the cell’s donor mix · {speciesLabel(cell!.stock.mix) || 'Unavailable'}. The species proxy
                below is for taper.
              </p>
              <Stem t={tree} />
            </>
          ) : (
            <>
              <Readouts
                row={{
                  [data.s.estimated ? 'Raster ha' : 'Observed ha']: o.observed,
                  'Modelled ha': o.ha,
                  'Crown candidates': o.trees.length,
                  'Est. stems >10 m': m?.stems ?? null,
                  'Est. net m³': m?.volume ?? null,
                  'Out of range ha': o.flagged,
                }}
              />
              {o.observed < o.total - 0.00001 && (
                <InlineAlert tone="info">Gaps in the height grid. Totals exclude unsupported ground.</InlineAlert>
              )}
              {o.total - o.ha > 0.00001 && (
                <p className="text-xs">
                  {fmt(o.total - o.ha, 4)} ha excluded from the inventory model. Check calibration and coverage for open
                  cells, missing data or ambiguous satellite zeros.
                </p>
              )}
              {cell && (
                <p className="text-xs">
                  {cell.support} · VRI {speciesLabel(cell.mix)} ·{' '}
                  {cell.outside
                    ? 'Outside the calibration range'
                    : cell.summary
                      ? 'Within individual predictor ranges'
                      : 'No model'}
                </p>
              )}
              <SelectField label="Report" value={view} onChange={(e) => setReport({ stockMap, view: e.target.value })}>
                <option value="mass">Biomass and carbon</option>
                <option value="summary">Inventory attributes</option>
                <option value="classes">2 m tree list and cohorts</option>
                <option value="products">Log products and value</option>
                <option value="habitat">Winter cover and carbon</option>
                <option value="structure">Crown distributions</option>
              </SelectField>
              {view === 'mass' && (
                <>
                  <p className="text-xs font-medium">Aboveground stocks · {fmt(data.settings.carbon * 100)}% carbon</p>
                  <Schedule
                    title="Stock estimates"
                    rows={[
                      {
                        Source: 'Tree dots',
                        'Dry t': o.stock.mapped?.biomass ?? null,
                        't C': o.stock.mapped?.carbon ?? null,
                      },
                      {
                        Source: 'Hybrid',
                        'Dry t': o.stock.hybrid?.biomass ?? null,
                        't C': o.stock.hybrid?.carbon ?? null,
                      },
                      { Source: 'VRI', 'Dry t': o.stock.vriBio, 't C': o.stock.vriC },
                    ]}
                  />
                  <p className="text-xs">
                    Separate estimates. Dots cover {o.stock.scored} of {o.trees.length} candidates. Hybrid covers{' '}
                    {fmt(o.stock.covered)} of {fmt(m?.stems)} modelled stems across {fmt(o.ha, 3)} ha. VRI covers{' '}
                    {fmt(o.stock.vriHa, 3)} ha.
                  </p>
                  {o.stock.hybrid && (
                    <Readouts
                      row={{
                        'Hybrid t/ha': o.stock.hybrid.biomass / o.ha,
                        'Hybrid t C/ha': o.stock.hybrid.carbon / o.ha,
                      }}
                    />
                  )}
                  <Schedule
                    title="Dry mass by component"
                    rows={(['wood', 'bark', 'branches', 'foliage'] as const).map((k) => ({
                      Component: k,
                      'Dots t': o.stock.mapped?.[k] ?? null,
                      'Hybrid t': o.stock.hybrid?.[k] ?? null,
                    }))}
                  />
                  {cell && (
                    <p className="text-xs">
                      Species weights for dots · {speciesLabel(cell.stock.mix) || 'Unavailable'}
                    </p>
                  )}
                  {(o.stock.outside > 0 || o.stock.peakOutside > 0) && (
                    <p className="text-xs">
                      {o.stock.peakOutside} dots and {fmt(o.stock.outside)} estimated stems fall outside the fitted
                      height or diameter ranges.
                    </p>
                  )}
                  <p className="text-xs">
                    Dots use estimated diameter, peak height and supported donor species shares. Hybrid weights each
                    live field tree separately. Unsupported species are omitted. Roots, soil and dead wood are excluded
                    from both estimates.
                  </p>
                </>
              )}
              {view === 'summary' && summary && (
                <>
                  <Readouts
                    row={{
                      'Stems/ha': m!.sph,
                      'Merch. stems': m!.merchantable,
                      'Merch. stems/ha': m!.merch,
                      'Suppressed/ha': m!.suppressed,
                      'Mean DBH cm': m!.dbh,
                      'QMD cm': m!.qmd,
                      'Top height m': m!.top,
                      'Lorey height m': m!.lorey,
                      'Max donor m': m!.max,
                      'BA m²/ha': m!.basal,
                      'Gross m³/ha': m!.gross,
                      'Net m³/ha': m!.net,
                      'Retained share': m!.retained,
                      'Net m³/stem': m!.piece,
                      'Area-only stems/ha': sum(cells, (c) => (c.abaSph ?? 0) * c.ha) / o.ha,
                      'Area-only net m³': sum(cells, (c) => (c.abaNet ?? 0) * c.ha),
                    }}
                  />
                  <Schedule rows={[metrics(summary)]} title="Hybrid attributes" />
                </>
              )}
              {view === 'classes' && summary && (
                <>
                  <p className="text-xs">
                    Expected merchantable stems by height. The final class includes all stems ≥48 m.
                  </p>
                  <Schedule
                    title="Height classes"
                    rows={summary.classes.map((c) => ({
                      'Class m': c.lo === 48 ? '48+' : c.lo + '–' + (c.lo + 2),
                      Stems: c.count,
                      'Per ha': c.sph,
                      'DBH cm': c.dbh,
                    }))}
                  />
                  <p className="text-xs font-medium">Field donor species by merchantable height rank</p>
                  <Schedule
                    title="Height cohorts"
                    rows={summary.cohorts.map((c) => ({
                      Rank: c.lo * 100 + '–' + c.hi * 100 + '%',
                      Stems: c.count,
                      Mix: speciesLabel(c.mix),
                    }))}
                  />
                  <p className="text-xs">
                    Tallest first. Donor species reflect the calibration plots. Local composition comes from the VRI.
                  </p>
                </>
              )}
              {view === 'products' && (
                <>
                  <p className="text-xs font-medium">
                    Mapped candidates · {o.cut} of {o.trees.length} with taper
                  </p>
                  {o.cut > 0 && (
                    <>
                      <Readouts
                        row={{
                          Logs: o.logs,
                          'Logs/ha of property': o.logs / o.total,
                          'Paid m³': o.paid,
                          'Paid m³/log': o.logs ? o.paid / o.logs : null,
                          'Trim m³': sum(o.trees, (t) => t.cut?.trim ?? 0),
                          'Residual m³': sum(o.trees, (t) => t.cut?.residual ?? 0),
                          'Gross CAD': o.cad,
                        }}
                      />
                      <Schedule
                        rows={productRows(o.trees.map((t) => ({ ...t, weight: 1 })))}
                        title="Mapped candidate sorts"
                      />
                      <NumberField
                        label="Assumed operating cost · CAD/ha"
                        min={0}
                        value={cost}
                        onValueChange={(n) => setCost(Math.max(0, n))}
                      />
                      <p className="text-xs">
                        Candidate value less cost over {fmt(o.total)} ha · CAD {fmt(o.cad - cost * o.total)}
                      </p>
                    </>
                  )}
                  <p className="text-xs font-medium">Alternative cut from the reconstructed list</p>
                  <p className="text-xs">
                    Uses class means and VRI shares or the override. Taper covers{' '}
                    {fmt(sum(recon, (r) => (r.cut ? r.weight : 0)))} of {fmt(o.merchantable)} expected merchantable
                    stems. Top bands start at the indicated cm and span 2 cm.
                  </p>
                  <Schedule rows={productRows(recon)} title="Reconstructed sorts" />
                  <p className="text-xs">
                    Use either schedule independently. These scenarios omit tree defects, mill recovery and actual
                    grades.
                  </p>
                </>
              )}
              {view === 'habitat' && (
                <>
                  <Readouts
                    row={{
                      'VRI carbon t C': o.carbonHa ? o.carbon : null,
                      'Carbon area ha': o.carbonHa,
                      'Canopy only ha': sum(cells, (c) => (c.winter === 'Canopy only' ? c.observed : 0)),
                      'Unclassified ha': sum(cells, (c) => (c.winter === 'Unknown' ? c.total : 0)),
                    }}
                  />
                  {cell && (
                    <Readouts
                      row={{
                        'VRI year': v?.year ?? null,
                        'VRI age': v?.age ?? null,
                        'VRI height m': v?.height ?? null,
                        'Canopy P95 m': cell.x[2] ?? null,
                        'VRI closure %': v?.closure ?? null,
                        'Cover >3 m %': cell.cover,
                        'VRI live/ha': v?.live ?? null,
                        'VRI dead/ha': v?.dead ?? null,
                        'VRI biomass t/ha': v?.biomass ?? null,
                        Screen: cell.winter,
                      }}
                    />
                  )}
                  <Schedule
                    title="Cover screen"
                    rows={['Both', 'VRI only', 'Canopy only', 'Neither', 'Unknown'].map((k) => ({
                      Screen: k,
                      'Area ha': sum(cells, (c) => (c.winter === k ? c.total : 0)),
                    }))}
                  />
                  <p className="text-xs">
                    VRI uses age, height and closure. Canopy uses P95 and cover above 3 m. This sensitivity test is
                    unverified for wildlife. Carbon uses the majority stand’s stem, bark, foliage and branch biomass ×{' '}
                    {data.settings.carbon}.
                  </p>
                </>
              )}
              {view === 'structure' && o.trees.length > 0 && (
                <>
                  <SectionChart
                    points={o.trees.map((t) => [t.h, t.dbh])}
                    scatter
                    xTitle="Crown height · m"
                    yTitle="Predicted diameter · cm"
                  />
                  <p className="text-xs">Candidate height · m</p>
                  <ValueHistogram
                    label="Candidate height m"
                    figureName={(format) => 'tree-height.' + (format === 'json' ? 'graph-kit.json' : format)}
                    unit="crowns"
                    histogram={histogram(o.trees.map((t) => t.h))}
                  />
                  <p className="text-xs">Predicted diameter · cm</p>
                  <ValueHistogram
                    label="Predicted DBH cm"
                    figureName={(format) => 'tree-diameter.' + (format === 'json' ? 'graph-kit.json' : format)}
                    unit="crowns"
                    histogram={histogram(o.trees.map((t) => t.dbh))}
                  />
                </>
              )}
              {!summary && <p className="text-xs">No supported hybrid prediction for this selection.</p>}
            </>
          )}
        </div>
      </SidebarSection>
    </>
  )
}
