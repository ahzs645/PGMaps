import {
  horseflyNotice,
  horseflyNote,
  horseflyProvision,
  horseflyOrder,
  horseflyReference,
  horseflyUnits,
} from '@/lib/legal/horsefly'
import { bivouacGazette, bivouacPlan } from '@/lib/legal/watershedOrders'
import { watershedChecks, sourceOf } from '@/lib/legal/watershedOrders'
import { historyWorker } from './state/web'
import { basinsToMeasure } from './nearby'
import { shapeBounds } from '../block-planning/baselineImport'
import { basemapStyles } from '@/components/ui/map-satellite-imagery'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAtom } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { Droplets, Download } from 'lucide-react'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead, useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { PlanBlockOffer, usePlanBlockRequested, type PlanBlock } from '@/components/forestry/PlanBlockOffer'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { Button } from '@/components/ui/button'
import { SelectField, NumberField, NullableNumberField } from '@/components/ui/form-field'
import { Map, WORKSPACE_MAP_CONTROLS } from '@/components/ui/map'
import { MapFillLayer } from '@/components/ui/map-layers'
import { InlineAlert } from '@/components/ui/map-panels'
import { downloadText } from '@/lib/download'
import { myDefaults } from '@/lib/forestry/myDefaults/web'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import {
  HISTORY_YEAR,
  matchingSnapshots,
  projectClearing,
  footprint,
  reference,
  orders,
  orderLink,
  exceeds,
  type Basin,
  type Transfer,
} from './model'
import {
  examplesAtom,
  historyAtom,
  nearbyAtom,
  choiceAtom,
  transferAtom,
  settingsAtom,
  showMapAtom,
  workerAtom,
} from './state/assessment'

const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
const ha = (x: number) => number.format(x) + ' ha'
const pct = (x: number) => x.toFixed(2) + '%'
const panel = 'rounded-xl border bg-card p-4 space-y-4'
const muted = 'text-sm text-muted-foreground'
const palette = { basin: '#087f8c', harvest: '#c88522', fire: '#b34639', block: '#713ac5' }
function BasinMap({ basin, block }: { basin: Basin; block?: Transfer }) {
  const [showMap, toggle] = useAtom(showMapAtom)
  const data = useMemo((): GeoJSON.FeatureCollection => {
    const shapes = [
      { geometry: basin.geometry, color: palette.basin },
      ...basin.rows.map((r) => ({ geometry: r.geometry, color: r.kind === 'fire' ? palette.fire : palette.harvest })),
      ...(block ? [{ geometry: block.geometry, color: palette.block }] : []),
    ]
    return {
      type: 'FeatureCollection',
      features: shapes.map(({ geometry, color }, id) => ({
        type: 'Feature',
        geometry,
        properties: { id, color, opacity: id === 0 ? 0.12 : 0.65 },
      })),
    }
  }, [basin, block])
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="h-80 sm:h-[420px]">
        <Map
          key={basin.name}
          styles={basemapStyles(showMap ? 'map' : 'none')}
          bounds={shapeBounds(basin.geometry)}
          fitBoundsOptions={{ padding: 30 }}
          controls={WORKSPACE_MAP_CONTROLS}
        >
          <MapFillLayer
            data={data}
            fillColor={['get', 'color']}
            fillOpacity={['get', 'opacity']}
            lineColor={['get', 'color']}
            lineWidth={1}
            idProperty="id"
          />
        </Map>
      </div>
      <div className="flex flex-wrap gap-4 p-3 text-xs">
        <Button size="sm" variant="outline" aria-pressed={showMap} onClick={() => toggle(!showMap)}>
          {showMap ? 'Hide basemap' : 'Show basemap'}
        </Button>
        {Object.entries(palette)
          .filter(([k]) => k !== 'block' || block)
          .map(([k, v]) => (
            <span key={k} className="flex items-center gap-1.5 capitalize">
              <span className="size-3 rounded-sm" style={{ background: v }} />
              {k}
            </span>
          ))}
      </div>
    </div>
  )
}

function Assessment({
  basin,
  block,
  projection,
}: {
  basin: Basin
  block?: Transfer
  projection: ReturnType<typeof projectClearing>
}) {
  const [settings, set] = useAtom(settingsAtom)
  const { years, fire, target } = settings
  const { year, mapped, proposal, rows, now, valid } = projection
  const horsefly = horseflyReference(basin.ref)
  const limit = reference(basin.ref)
  const [tag, unit] = basin.ref?.split('-') ?? []
  const order = orders.find((o) => o.id === tag)
  const checks = order && watershedChecks(order, unit && unit !== 'group' ? Number(unit) : undefined)
  function comparison(value: number, strict: boolean, label: string) {
    const delta = (basin.ha * value) / 100 - now.after
    return (
      <div className="rounded-lg bg-muted p-3 text-sm">
        <strong>
          {label} {strict ? ' < ' : ' ≤ '}
          {value}%
        </strong>
        {valid && (
          <p>
            {exceeds(now.percent, value, strict) ? 'At or beyond the excluded range' : 'Within the numerical range'} ·{' '}
            {ha(Math.abs(delta))} {delta < 0 ? 'above' : 'to'} the line. {strict && 'Equality is excluded.'}
          </p>
        )}
      </div>
    )
  }
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.7fr)_minmax(20rem,1fr)]">
        <div className="min-w-0 space-y-3">
          <BasinMap basin={basin} block={block} />
          <p className={muted}>
            {basin.source ?? 'BC Data Catalogue · 20 Dec 2026 snapshot · simplified outlines'} · {basin.rows.length}{' '}
            disturbance groups by year and type.
          </p>
          {basin.rows.length === 0 && (
            <InlineAlert tone="warning">
              No mapped cutblocks or historical fires returned. Other disturbances may exist.
            </InlineAlert>
          )}
        </div>
        <section className={panel}>
          <h2 className="font-semibold">Harvest scenario · {year}</h2>
          {block?.year !== undefined && (
            <p className={muted}>
              {block.schedule && `${block.schedule} · `}Scheduled for {block.year}.{' '}
              {block.year < HISTORY_YEAR
                ? 'This cut predates the baseline. Only a hypothetical cut in 2026 is shown.'
                : 'Only this block is added to the 2026 history. No other new disturbances are modelled.'}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3">
            {mapped ? (
              <div className="text-sm">
                Block in basin<strong className="block">{ha(mapped.ha)}</strong>
              </div>
            ) : (
              <NumberField
                label="New clearing"
                unit="ha"
                min={0}
                max={basin.ha}
                step={0.1}
                value={proposal}
                onValueChange={(proposal) => set({ ...settings, proposal })}
              />
            )}
            <NullableNumberField
              label="Planning target"
              unit="%"
              min={0}
              max={100}
              step={0.1}
              value={target}
              placeholder="Optional"
              onValueChange={(target) => set({ ...settings, target })}
            />
            <NumberField
              label="Full recovery"
              min={1}
              max={100}
              unit="yr"
              value={years}
              onValueChange={(years) => set({ ...settings, years })}
            />
            <NumberField
              label="Initial fire effect"
              min={0}
              max={100}
              unit="%"
              value={fire}
              onValueChange={(fire) => set({ ...settings, fire })}
            />
          </div>
          <p className={muted}>
            {mapped
              ? 'The block is clipped to the basin. Its prior modeled disturbance is replaced. Verify boundaries before use.'
              : 'Enter net new hectares on recovered ground, excluding any existing disturbance.'}{' '}
            Clearing starts at 100%. Both disturbance types recover linearly.
          </p>
          {!valid && (
            <InlineAlert tone="warning">
              {mapped?.ha === 0
                ? 'Block outside this basin. Select an intersecting watershed.'
                : 'Proposed clearing exceeds the available area.'}
            </InlineAlert>
          )}
          {limit ? (
            horsefly ? (
              <p className="font-medium">Table 2.0 · forest land ECA ≤ {limit.limit}%</p>
            ) : (
              comparison(
                limit.limit,
                limit.strict,
                order?.conflict ? 'Combined screening reference' : 'Order reference',
              )
            )
          ) : (
            <p className={muted}>No numeric objective linked to this boundary. Check applicable orders and plans.</p>
          )}
          {horsefly && (
            <p className={muted}>
              <a href={horseflyOrder} target="_blank" rel="noreferrer" className="underline">
                {horsefly[0]} · Table 2.0
              </a>{' '}
              · {horseflyNotice} {horseflyNote(basin.ref)} This calculator uses total polygon area. Obtain a forest-land
              calculation before comparing.
            </p>
          )}
          {order?.conflict && (
            <p className={muted}>
              <a className="underline" href={bivouacGazette}>
                BC Gazette
              </a>{' '}
              ·{' '}
              <a className="underline" href={bivouacPlan}>
                BCTS review copy
              </a>
            </p>
          )}
          {order && checks && (
            <div className="space-y-2 text-sm">
              <a className="font-medium underline" href={orderLink(order)} target="_blank" rel="noreferrer">
                F-7-{order.id} · {order.provision}
              </a>
              {unit && unit !== 'group' && checks.limits.length > 0 && (
                <p>Check each area separately · {checks.limits.join(' · ')}</p>
              )}
              {checks.reminders.map((t) => (
                <p className={muted} key={t}>
                  {t}
                </p>
              ))}
            </div>
          )}
          {target !== null && comparison(target, false, 'User target')}
          <p className={muted}>
            Screening estimate only. A difference in ECA hectares does not authorize that much harvest.
          </p>
        </section>
      </div>
      <section className={panel}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            ['Basin area', ha(basin.ha)],
            ['Baseline ECA', pct(now.before)],
            ['With clearing', valid ? pct(now.percent) : '—'],
            ['Net ECA change', valid ? ha(now.after - now.base) : '—'],
          ].map(([k, v]) => (
            <div key={k}>
              <div className={muted}>{k}</div>
              <strong className="text-xl tabular-nums">{v}</strong>
            </div>
          ))}
        </div>
        <p className={muted}>
          Baseline {ha(now.base)} equivalent · {ha(now.harvest)} from harvest and {ha(now.burn)} from fire.{' '}
          {valid && 'After clearing ' + ha(now.after) + ' equivalent.'}
        </p>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-semibold">Recovery without further disturbance</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={!valid}
            onClick={() =>
              downloadText(
                JSON.stringify(
                  {
                    basin: basin.name,
                    source: basin.source ?? 'BC snapshot 2026-12-20',
                    basinHa: basin.ha,
                    orderReference: basin.ref,

                    order: horsefly
                      ? {
                          source: horseflyOrder,
                          provision: horseflyProvision,
                          checks: [horseflyNotice, horseflyNote(basin.ref)].filter(Boolean),
                          denominator: 'Forest land required. Estimate uses total polygon area.',
                        }
                      : order
                        ? { source: orderLink(order), provision: order.provision, checks }
                        : undefined,
                    limit,
                    planningTarget: target,
                    years,
                    firePercent: fire,
                    proposalHa: proposal,
                    block: block?.name,
                    schedule: block?.schedule,
                    scheduledYear: block?.year,
                    harvestYear: year,
                    historyThrough: HISTORY_YEAR,
                    method: 'Linear screening only. Latest recorded disturbance wins. No legal determination.',
                    rows,
                  },
                  null,
                  2,
                ),
                'watershed-eca.json',
                'application/json',
              )
            }
          >
            <Download className="size-4" />
            Export
          </Button>
        </div>
        {rows.map((r) => (
          <div
            key={r.year}
            className="grid grid-cols-[3rem_1fr_4rem_4rem] items-center gap-2 text-right text-xs tabular-nums"
          >
            <span className="text-left">{r.year}</span>
            <div className="space-y-1">
              <div className="h-1.5 rounded bg-muted">
                <div className="h-full rounded bg-slate-500" style={{ width: r.before + '%' }} />
              </div>
              {valid && (
                <div className="h-1.5 rounded bg-muted">
                  <div className="h-full rounded bg-teal-600" style={{ width: r.percent + '%' }} />
                </div>
              )}
            </div>
            <span>{pct(r.before)}</span>
            <strong>{valid ? pct(r.percent) : '—'}</strong>
          </div>
        ))}
        <p className={muted}>
          Grey and first column show the baseline. Teal and second column include clearing. Bars span 0–100% of the
          basin.
        </p>
      </section>
    </>
  )
}
function Orders() {
  return (
    <details className={panel}>
      <summary className="cursor-pointer font-semibold">
        Fisheries-sensitive watershed objectives · Omineca orders and Horsefly River
      </summary>
      <p className={muted}>
        Check every overlapping unit, combined headwater area and entire watershed. Open the signed orders for maps,
        other objectives and applicability. Confirm amendments, the applicable forest stewardship plan and hydrologist’s
        method in{' '}
        <Link className="underline" to="/dev/forestry/legal-review">
          Legal review
        </Link>{' '}
        and with the district.
      </p>
      <details className="border-t pt-2 text-sm">
        <summary className="cursor-pointer font-medium">Horsefly River · F-5-001 · 33 ECA targets</summary>
        <p className="my-2">{horseflyNotice} Basins and sub-basins overlap. Never sum them.</p>
        <a href={horseflyOrder} className="underline">
          Read Table 2.0
        </a>
        <ul className="mt-2 space-y-1">
          {Object.entries(horseflyUnits)
            .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))
            .map(([unit, [name, n]]) => (
              <li key={unit}>
                Unit {unit} · {name} · {n == null ? 'No whole-watershed percentage' : n + '%'}{' '}
                {horseflyNote('horsefly-' + unit)}
              </li>
            ))}
        </ul>
      </details>
      {orders.map((o) => {
        const checks = watershedChecks(o)
        return (
          <details key={o.id} className="border-t pt-2 text-sm">
            <summary className="cursor-pointer font-medium">
              {o.name} · F-7-{o.id} ·{' '}
              {o.conflict
                ? 'Combined ≤ 30% · ID discrepancy'
                : o.whole
                  ? 'Watershed ' + (o.strict ? '< ' : '≤ ') + o.whole + '%'
                  : o.group
                    ? 'Combined units ≤ ' + o.group[1] + '%'
                    : 'Unit limits only'}
            </summary>
            <div className="mt-2 space-y-1.5">
              {checks.limits.length > 0 && <p>{checks.limits.join(' · ')}</p>}
              {checks.reminders.map((t) => (
                <p key={t}>{t}</p>
              ))}
              <a className="inline-block underline" href={orderLink(o)} target="_blank" rel="noreferrer">
                {o.provision} · effective {sourceOf(o).effectiveOn} · PDF
              </a>
            </div>
          </details>
        )
      })}
      <p className={muted}>
        This selection is incomplete. Community water supply, fish habitat and a designated fisheries-sensitive
        watershed are separate checks. No province-wide percentage is assumed.{' '}
        <a className="underline" href="https://www.env.gov.bc.ca/wld/frpa/fsw/approved.html">
          Provincial orders
        </a>
      </p>
    </details>
  )
}
function Workbench() {
  const requested = usePlanBlockRequested()
  const [input, transfer] = useAtom(transferAtom)
  const block = input?.kind === 'block' ? input : undefined
  const examples = useRead(examplesAtom)
  const [index, choose] = useAtom(choiceAtom)
  const [settings, set] = useAtom(settingsAtom)
  const [history, load] = useOwnedRun(historyAtom)
  const [nearby, search] = useOwnedRun(nearbyAtom)
  const result = settledSuccess(history)
  const places = settledSuccess(nearby)
  const snapshots = useMemo(() => {
    if (block && examples.data) return matchingSnapshots(examples.data, block.geometry)
    return requested ? undefined : examples.data
  }, [requested, block, examples.data])
  const basin = index < 0 ? result : snapshots?.[index]
  const mapped = useMemo(() => basin && footprint(basin, block?.geometry), [basin, block])
  const projection = basin && projectClearing(basin, settings, mapped, block?.year)
  const applied = (candidate: PlanBlock) =>
    block?.name === candidate.name &&
    block.year === candidate.year &&
    block.schedule === candidate.schedule &&
    shapeSignature(block.geometry) === shapeSignature(candidate.geometry)
  function select(i: number) {
    choose(i)
    set({ years: myDefaults().assume.recovery, fire: 100, proposal: 0, target: null })
  }
  function assess(b: Pick<Basin, 'geometry' | 'name' | 'ref'>) {
    select(-1)
    load(b)
  }
  // A block from the plan needs no choosing: measure it in the boundary an order limits, or the one that holds it.
  const [arrived, setArrived] = useState<Transfer | null>(null)
  const measured = useRef<Transfer | null>(null)
  const measure = useEffectEvent((found: NonNullable<typeof places>) => {
    const [first] = basinsToMeasure(found.matches)
    if (first) assess(first)
  })
  useEffect(() => {
    if (!arrived || !places || measured.current === arrived) return
    measured.current = arrived
    measure(places)
  }, [arrived, places])
  const error = failureText(history, 'History unavailable') || failureText(nearby, 'Watershed lookup failed')
  return (
    <div className="mx-auto max-w-6xl space-y-5 pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:pt-6">
      <ToolPageHeader
        title="Watershed ECA"
        back={<ForestryBackLink variant="text" />}
        eyebrow="Forest hydrology"
        eyebrowIcon={Droplets}
        description="Estimate equivalent clearcut area from recorded harvests and fires, then compare proposed clearing with recovery over time."
      />
      <PlanBlockOffer
        action="Use this block"
        detail="Finds the watersheds this block is in, picks one and reads its harvest and fire history. The block's bounding box is sent to DataBC. You can choose another boundary after."
        onUse={({ name, geometry, schedule, year }) => {
          search(Atom.Reset)
          load(Atom.Reset)
          select(0)
          const next: Transfer = { kind: 'block', name, geometry, schedule, year }
          transfer(next)
          search(next)
          setArrived(next)
        }}
        applied={applied}
        result={(candidate) =>
          basin && applied(candidate) && projection?.valid && projection.year === candidate.year
            ? `${basin.name} (${basin.source ? 'DataBC' : 'snapshot'}) · ${projection.year} ECA ${pct(projection.now.before)} → ${pct(projection.now.percent)} · ${ha(projection.proposal)} in basin · ${settings.years} yr recovery · ${settings.fire}% fire effect`
            : null
        }
      />
      {!requested && (
        <div className="flex flex-wrap gap-3 text-sm font-medium underline">
          <Link to="/dev/forestry/block-planning">Block planning</Link>
          <Link to="/dev/forestry/road-design">Road design · Drainage</Link>
          <Link to="/dev/forestry/castor">Castor</Link>
        </div>
      )}
      {input && (
        <section className={panel}>
          <h2 className="font-semibold">
            {requested ? 'Search DataBC' : `${block ? 'Proposed block' : 'Upstream catchment'} · ${input.name}`}
          </h2>
          <p className={muted}>
            Search sends the bounding box and matched forestry watershed IDs to DataBC for fisheries-sensitive and
            community watersheds and named basins up to stream order 5. Reading history requests public cutblocks and
            fire perimeters around the boundary. No plan names are sent.
          </p>
          <div className="flex flex-wrap gap-2">
            {!block && (
              <Button disabled={history.waiting} onClick={() => assess(input)}>
                Read catchment history
              </Button>
            )}
            <Button variant="outline" disabled={nearby.waiting} onClick={() => search(input)}>
              {nearby.waiting ? 'Searching…' : 'Find overlapping watersheds'}
            </Button>
          </div>
          {places && (
            <>
              <p className={muted}>
                {places.matches.length} overlapping boundaries returned. Check every relevant scale. A missing match
                does not establish absence.
              </p>
              {places.missing.length > 0 && (
                <InlineAlert tone="warning">
                  Incomplete lookup · {places.missing.join(', ')} unavailable or search too broad.
                </InlineAlert>
              )}
              {places.matches.map((m, i) => (
                <div key={i} className="flex items-center justify-between gap-2 border-t pt-2 text-sm">
                  <span>
                    {m.name} · {ha(m.inside)} overlap
                  </span>
                  <Button size="sm" variant="outline" disabled={history.waiting} onClick={() => assess(m)}>
                    Read history
                  </Button>
                </div>
              ))}
            </>
          )}
        </section>
      )}
      {examples.error && (
        <InlineAlert tone="error">
          {examples.error}
          <Button onClick={examples.retry}>Retry</Button>
        </InlineAlert>
      )}
      {examples.loading && <p role="status">Loading provincial examples…</p>}
      {block && snapshots && (snapshots.length > 0 || !result) && (
        <p className={muted}>
          {snapshots.length
            ? `${snapshots.length} overlapping snapshot ${snapshots.length === 1 ? 'boundary' : 'boundaries'}. Check each relevant scale. Use the search above for current boundaries.`
            : 'No local example overlaps this block. Find overlapping watersheds above, then read history for a matching boundary.'}
        </p>
      )}
      {((snapshots && snapshots.length > 0) || result) && (
        <SelectField label="Assessment boundary" value={index} onChange={(e) => select(Number(e.target.value))}>
          {input && (result || index < 0) && <option value={-1}>{result?.name ?? 'Choose a boundary above'}</option>}
          {snapshots?.map((b, i) => (
            <option key={b.name} value={i}>
              {b.name} · {ha(b.ha)}
              {block ? ' · Snapshot' : ''}
            </option>
          ))}
        </SelectField>
      )}
      {index < 0 && history.waiting && (
        <p role="status">
          Reading and clipping harvest and fire history…{' '}
          <Button variant="outline" onClick={() => load(Atom.Interrupt)}>
            Cancel
          </Button>
        </p>
      )}
      {error && <InlineAlert tone="error">{error}</InlineAlert>}
      {basin && projection && <Assessment key={basin.name} basin={basin} block={block} projection={projection} />}
      <details className={panel}>
        <summary className="cursor-pointer font-semibold">Try a watershed check in Block planning</summary>
        <p className={muted}>
          Download a test rectangle and use Blocks → Import blocks in a practice plan. In Review → On this ground, read
          the selected footprint. These shapes illustrate real mapped features and represent no proposed operations.
        </p>
        <ul className="space-y-2 text-sm">
          <li>
            <a className="font-medium underline" href="/examples/eca/anzac-unit-7.geojson" download>
              Prince George · Anzac Unit 7 · GeoJSON
            </a>{' '}
            — compare the unit, combined headwaters and entire watershed.
          </li>
          <li>
            <a className="font-medium underline" href="/examples/eca/quesnel-fish-habitat.geojson" download>
              Quesnel · critical fish habitat · GeoJSON
            </a>{' '}
            — inspect the Map 4 harvest restriction and exceptions in objectives 12 and 13.
          </li>
          <li>
            <a className="font-medium underline" href="/examples/eca/horsefly-molybdenite.geojson" download>
              Horsefly · Molybdenite Creek · GeoJSON
            </a>{' '}
            — check both Units 12 and 15 and read the forest cover recommendation for Unit 15.
          </li>
          <li>
            <a className="font-medium underline" href="/examples/eca/bivouac-unit-1.geojson" download>
              Bivouac · Unit 1 · GeoJSON
            </a>{' '}
            — check the harvest exclusion independently of the combined ECA target.
          </li>
        </ul>
      </details>
      <Orders />
      <details className={panel}>
        <summary className="cursor-pointer font-semibold">Data, assumptions and limitations</summary>
        <p>
          For each year, divide unrecovered equivalent hectares by the whole basin area, including non-harvestable land.
          The latest event takes priority where polygons overlap, with harvest first for ties. The 40-year linear
          default is an editable scenario, not the Omineca monitoring method.
        </p>
        <p>
          BC consolidated cutblocks and historical fire perimeters, 1926–2026. Full cutblock footprints and fire bounds
          can overstate disturbance. This screen omits actual stand height, fire severity, insects, roads, partial
          retention and other land uses. Check current inventory, recovery curves and coverage before relying on it.
        </p>
        <p>
          Seebach uses mapped fisheries-sensitive units. Bouchie uses the Freshwater Atlas named boundary. Troll is a
          designated community watershed. Example areas were measured in BC Albers before simplifying the displayed
          polygons. Block overlaps with examples are approximate.
        </p>
        <a className="underline" href="https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc">
          Contains information licensed under the Open Government Licence – British Columbia
        </a>
      </details>
    </div>
  )
}
export default function WatershedEca() {
  useDocumentTitle('Watershed ECA · PGMaps')
  const { key, state } = useLocation()
  const input = usePlanBlockRequested() ? null : (state as Transfer | null)
  return (
    <ToolState
      key={key}
      initialValues={[
        [workerAtom, historyWorker],
        [settingsAtom, { years: myDefaults().assume.recovery, fire: 100, proposal: 0, target: null }],
        [transferAtom, input],
        [choiceAtom, input?.kind === 'basin' ? -1 : 0],
      ]}
    >
      <Workbench />
    </ToolState>
  )
}
