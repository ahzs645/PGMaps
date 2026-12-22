import * as plots from '@/lib/plotExport'
import { FigureMenu } from '@/components/FigureMenu'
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
import { ECA_TOOL, type EcaCommand } from './interface/tool'
import { groundWorker, historyWorker } from './state/web'
import { basinsToMeasure } from './nearby'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAtom } from '@effect/atom-react'
import { Atom } from 'effect/reactivity'
import { ToolState } from '@/lib/state/web/ToolState'
import { useRead, useOwnedRun } from '@/lib/state/web/hooks'
import { failureText, settledSuccess } from '@/lib/state/results'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { ForestryBackLink } from '@/components/dev/ForestryBackLink'
import { PlanBlockOffer, usePlanBlockRequested, type PlanBlock } from '@/components/forestry/PlanBlockOffer'
import { StepToolGate } from '@/components/interfaces/StepToolGate'
import { StepWorkspace, useStepWorkspace } from '@/components/interfaces/StepWorkspace'
import type { Opened } from '@/components/interfaces/stepTool'
import { Button } from '@/components/ui/button'
import { CheckboxField, FormField, StyledSelect, NumberField, NullableNumberField } from '@/components/ui/form-field'
import { InlineAlert, SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TilePane } from '@/components/ui/tiled-workspace'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InfoTip } from '@/components/ui/info-tip'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { downloadText } from '@/lib/download'
import { myDefaults } from '@/lib/forestry/myDefaults/web'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import {
  HISTORY_YEAR,
  matchingSnapshots,
  projectClearing,
  footprint,
  plannedIn,
  reference,
  orders,
  orderLink,
  type Basin,
  type Planned,
  type Transfer,
} from './model'
import { roomUnder, type Room } from './room'
import { RoadsAndSnow } from './RoadsAndSnow'
import { Schedules } from './Schedules'
import { BasinMap, ColourByControl } from './BasinMap'
import { barTop, byDecade } from './past'
import {
  examplesAtom,
  figuresAtom,
  groundWorkerAtom,
  historyAtom,
  nearbyAtom,
  choiceAtom,
  transferAtom,
  settingsAtom,
  showMapAtom,
  workerAtom,
} from './state/assessment'

type Settings = Atom.Type<typeof settingsAtom>

const number = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
const whole = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 0 })
const ha = (x: number) => number.format(x) + ' ha'
const pct = (x: number) => x.toFixed(2) + '%'
const share = (x: number) => x.toFixed(1) + '%'
const stack = 'space-y-3 text-sm'
const muted = 'text-xs leading-5 text-muted-foreground'
const LICENCE = 'https://www2.gov.bc.ca/gov/content/data/open-data/open-government-licence-bc'
const LEGAL_REVIEW = '/dev/forestry/legal-review'

interface Assessed {
  basin: Basin
  block?: Transfer
  planned: Planned[]
  projection: ReturnType<typeof projectClearing>
}
/** The order behind a boundary, and what it says of it. */
function orderFor(basin: Basin) {
  const [tag, unit] = basin.ref?.split('-') ?? []
  const order = orders.find((o) => o.id === tag)
  const checks = order && watershedChecks(order, unit && unit !== 'group' ? Number(unit) : undefined)
  return { horsefly: horseflyReference(basin.ref), limit: reference(basin.ref), unit, order, checks }
}

function Scenario({ basin, block, planned, projection }: Assessed) {
  const [settings, set] = useAtom(settingsAtom)
  const { years, fire, target } = settings
  const { year, mapped, proposal, valid } = projection
  const { horsefly, limit, unit, order, checks } = orderFor(basin)
  const comparison = (value: number, strict: boolean, label: string) => (
    <div className="rounded-lg bg-muted p-3 text-sm">
      <strong>
        {label} {strict ? ' under ' : ' up to '}
        {value}%
      </strong>
      {valid && (
        <p>
          {roomWords(
            roomUnder({ basin, settings, proposal, mapped, planned }, year, { limit: value, strict }),
            year,
            proposal > 0,
          ).join('. ')}
          . {strict && `${value}% itself is too much.`}
        </p>
      )}
    </div>
  )
  return (
    <SidebarSection title={`Harvest scenario · ${year}`} className={stack}>
      {block?.year !== undefined && (
        <p className={muted}>
          {block.schedule && `${block.schedule} · `}Scheduled for {block.year}.{' '}
          {block.year < HISTORY_YEAR
            ? 'This cut predates the baseline. Only a hypothetical cut in 2026 is shown.'
            : planned.length
              ? 'The baseline is the 2026 history and the plan’s other blocks. No other new disturbances are modelled.'
              : 'Only this block is added to the 2026 history. No other new disturbances are modelled.'}
        </p>
      )}
      {Boolean(block?.others?.length) && (
        <CheckboxField
          label="Count the plan’s other blocks"
          description={
            planned.length
              ? planned.map((cut) => `${cut.name}, ${ha(cut.ha)} in ${cut.year}`).join(' · ')
              : settings.alongside
                ? 'None of them are in this basin.'
                : 'Left out. The plan’s own figure counts them.'
          }
          checked={settings.alongside}
          onCheckedChange={(alongside) => set({ ...settings, alongside })}
        />
      )}
      <div className="grid grid-cols-2 items-start gap-3">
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
          max={200}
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
          comparison(limit.limit, limit.strict, order?.conflict ? 'Combined screening reference' : 'Order reference')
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
      <p className={muted}>Screening estimate only. Room under a percentage does not authorize that much harvest.</p>
    </SidebarSection>
  )
}

function Recovery({ settings, onTarget, ...assessed }: Assessed & { settings: Settings; onTarget: () => void }) {
  const { basin, block, projection } = assessed
  const { now, valid } = projection
  const [figures, show] = useAtom(figuresAtom)
  const schedules = block?.schedules
  const shown = figures === 'schedules' && !schedules ? 'ahead' : figures
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-auto py-2 pr-1 md:p-2 md:pr-4">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
        {[
          ['Basin area', whole.format(basin.ha) + ' ha'],
          ['Baseline ECA', pct(now.before)],
          ['With clearing', valid ? pct(now.percent) : '—'],
        ].map(([k, v]) => (
          <div key={k}>
            <div className={muted}>{k}</div>
            <strong className="text-xl tabular-nums">{v}</strong>
          </div>
        ))}
        <RoomLeft {...assessed} settings={settings} onTarget={onTarget} />
      </div>
      <p className={muted}>
        Baseline {ha(now.base)} equivalent · {ha(now.harvest)} from harvest and {ha(now.burn)} from fire
        {now.others !== 0 && `, with ${ha(now.others)} from the plan’s other blocks`}.{' '}
        {valid && 'After clearing ' + ha(now.after) + ' equivalent.'}
      </p>
      <SegmentedControl
        label="Figures to show"
        size="sm"
        className="max-md:[&>button]:px-1"
        value={shown}
        onChange={show}
        options={[
          { value: 'ahead', label: 'Years ahead' },
          { value: 'past', label: 'By decade' },
          ...(schedules ? [{ value: 'schedules' as const, label: 'Schedules' }] : []),
          { value: 'ground', label: 'Roads and snow' },
        ]}
      />
      {shown === 'ahead' ? (
        <YearsAhead basin={basin} projection={projection} />
      ) : shown === 'schedules' && schedules ? (
        <Schedules
          key={basin.name}
          basin={basin}
          schedules={schedules}
          current={block.scheduleId}
          settings={settings}
          limit={limitsOf(basin, settings.target)[0]}
        />
      ) : shown === 'ground' ? (
        <RoadsAndSnow
          block={block}
          year={projection.year}
          scenario={{
            basin,
            settings,
            planned: assessed.planned,
            mapped: projection.mapped,
            proposal: projection.mapped ? projection.proposal : 0,
          }}
        />
      ) : (
        <PastDecades basin={basin} projection={projection} settings={settings} />
      )}
    </div>
  )
}

/** The percentages this basin is weighed against: the order's, where it counts the whole basin the same way, then the target typed in. */
function limitsOf(basin: Basin, target: number | null) {
  const { horsefly, limit } = orderFor(basin)
  return [
    ...(limit && !horsefly ? [{ limit: limit.limit, strict: limit.strict, name: 'the order’s limit' }] : []),
    ...(target !== null ? [{ limit: target, strict: false, name: 'your target' }] : []),
  ]
}
/** Room left as it is told: the hectares, then what stands in the way or when the clearing would fit. */
function roomWords(room: Room, year: number, clearing: boolean) {
  if (room.fitsFrom === undefined && !room.already) return [`Room for ${whole.format(room.ha)} ha more in ${year}`]
  return [
    `${whole.format(-room.ha)} ha over`,
    ...(room.already && clearing ? ['It is over without this clearing'] : []),
    room.fitsFrom
      ? `${clearing ? 'This clearing would fit' : 'Back under'} from ${room.fitsFrom}`
      : `${clearing ? 'This clearing does not fit in any year' : 'Not back under in any year'} looked at`,
  ]
}
function RoomLeft({
  basin,
  planned,
  projection,
  settings,
  onTarget,
}: Assessed & { settings: Settings; onTarget: () => void }) {
  const { year, mapped, proposal, valid } = projection
  const limits = limitsOf(basin, settings.target)
  if (!limits.length)
    return (
      <div>
        <div className={muted}>Room left</div>
        <p className="text-xs leading-5">
          No limit on record. <TextButton onClick={onTarget}>Set a target</TextButton>
        </p>
      </div>
    )
  return limits.map(({ name, ...limit }) => {
    const room = valid && roomUnder({ basin, settings, proposal, mapped, planned }, year, limit)
    const [, ...why] = room ? roomWords(room, year, proposal > 0) : []
    return (
      <div key={name}>
        <div className={'flex items-center gap-1 ' + muted}>
          Room under {limit.limit}%
          <InfoTip label={`About room under ${limit.limit}%`}>
            <span className="block">
              The most recovered ground that could still be cleared in {year} and stay{' '}
              {limit.strict ? 'under' : 'within'} {name} then and every year after, with the plan’s other blocks counted
              where they are cut later.
            </span>
            <span className="block">A screening figure. It does not authorize that much harvest.</span>
          </InfoTip>
        </div>
        <strong className={cn('text-xl tabular-nums', why.length > 0 && 'text-destructive')}>
          {room ? (why.length ? `${whole.format(-room.ha)} ha over` : `${whole.format(room.ha)} ha`) : '—'}
        </strong>
        {why.map((line) => (
          <p key={line} className="text-xs">
            {line}
          </p>
        ))}
      </div>
    )
  })
}

/** ECA as the ground greens up, on a scale that fits it, with the order's limit where there is one to compare. */
function YearsAhead({ basin, projection: { rows, valid } }: Pick<Assessed, 'basin' | 'projection'>) {
  const { horsefly, limit } = orderFor(basin)
  const line = horsefly ? undefined : limit?.limit
  const top = barTop([...rows.flatMap((r) => [r.before, valid ? r.percent : 0]), line ?? 0])
  const width = (x: number) => ({ width: (100 * x) / top + '%' })
  return (
    <>
      <h2 className="font-semibold">Recovery without further disturbance</h2>

      <FigureMenu
        className="space-y-4"
        build={() =>
          plots.lines(
            'ECA recovery without further disturbance',
            'Year',
            '% of the basin',
            [
              { name: 'Baseline', color: '#64748b', points: rows.map((r) => [r.year, r.before]) },
              ...(valid
                ? [{ name: 'With clearing', color: '#0d9488', points: rows.map((r) => [r.year, r.percent] as const) }]
                : []),
            ],
            undefined,
            undefined,
            line === undefined
              ? undefined
              : [{ value: line, label: `${line}% in the order`, color: '#dc2626', extendScale: true }],
          )
        }
      >
        {rows.map((r) => (
          <div
            key={r.year}
            className="grid grid-cols-[3rem_1fr_4rem_4rem] items-center gap-2 text-right text-xs tabular-nums"
          >
            <span className="text-left">{r.year}</span>
            <div className="relative space-y-0.5">
              <div className="h-1.5 rounded bg-muted">
                <div className="h-full rounded bg-slate-500" style={width(r.before)} />
              </div>
              {valid && (
                <div className="h-1.5 rounded bg-muted">
                  <div className="h-full rounded bg-teal-600" style={width(r.percent)} />
                </div>
              )}
              {line !== undefined && (
                <span className="absolute -inset-y-1 w-0.5 bg-destructive" style={{ left: (100 * line) / top + '%' }} />
              )}
            </div>
            <span>{pct(r.before)}</span>
            <strong>{valid ? pct(r.percent) : '—'}</strong>
          </div>
        ))}
      </FigureMenu>
      <p className={muted}>
        Grey and first column show the baseline. Teal and second column include clearing. A full bar is {top}% of the
        basin.{line !== undefined && ` The red line is the ${line}% in the order.`}
      </p>
    </>
  )
}

/** What the baseline is made of: the hectares of each decade, and how much of them still counts. */
function PastDecades({
  basin,
  projection: { year },
  settings,
}: Pick<Assessed, 'basin' | 'projection'> & { settings: Settings }) {
  const rows = byDecade(basin, year, settings)
  const sum = (pick: (row: (typeof rows)[number]) => number) => rows.reduce((total, row) => total + pick(row), 0)
  if (!rows.length) return <p className={muted}>No mapped harvest or fire in this watershed.</p>
  const cells = (label: string, harvest: number, fire: number, counts: number) => (
    <>
      <th scope="row" className="py-1 text-left font-normal">
        {label}
      </th>
      {[harvest, fire, counts].map((x, i) => (
        <td key={i} className="py-1">
          {x ? whole.format(x) : '—'}
        </td>
      ))}
      <td className="py-1">{pct((100 * counts) / basin.ha)}</td>
    </>
  )
  return (
    <>
      <table className="w-full text-right text-xs tabular-nums">
        <thead className="text-muted-foreground">
          <tr className="align-bottom">
            {['Decade', 'Harvest, ha', 'Fire, ha', `Still counts in ${year}, ha`, 'ECA'].map((h, i) => (
              <th key={h} scope="col" className={'pb-1 font-normal' + (i ? '' : ' text-left')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.decade} className="border-t">
              {cells(r.decade + 's', r.harvest, r.fire, r.counts)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t font-semibold">
            {cells(
              'All',
              sum((r) => r.harvest),
              sum((r) => r.fire),
              sum((r) => r.counts),
            )}
          </tr>
        </tfoot>
      </table>
      <p className={muted}>
        Past harvest and fire only, before any planned block. Ground cut or burned twice is in its latest decade.
      </p>
    </>
  )
}

function exportEca({ basin, block, planned, projection }: Assessed, settings: Settings) {
  const { years, fire, target } = settings
  const { year, proposal, rows } = projection
  const { horsefly, limit, order, checks } = orderFor(basin)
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
        otherPlannedCuts: planned.length
          ? planned.map(({ name, year: cutYear, ha: inBasin }) => ({ name, year: cutYear, ha: inBasin }))
          : undefined,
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

function Orders() {
  return (
    <SidebarSection
      title="Fisheries-sensitive watershed objectives · Omineca orders and Horsefly River"
      className={stack}
    >
      <p className={muted}>
        Check every overlapping unit, combined headwater area and entire watershed. Open the signed orders for maps,
        other objectives and applicability. Confirm amendments, the applicable forest stewardship plan and hydrologist’s
        method in{' '}
        <Link className="underline" to={LEGAL_REVIEW}>
          Legal review
        </Link>{' '}
        and with the district.
      </p>
      <DisclosureRow className="border-t" title="Horsefly River · F-5-001" summary="33 ECA targets">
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
      </DisclosureRow>
      {orders.map((o) => {
        const checks = watershedChecks(o)
        return (
          <DisclosureRow
            key={o.id}
            className="border-t"
            title={`${o.name} · F-7-${o.id}`}
            summary={
              o.conflict
                ? 'Combined ≤ 30% · ID discrepancy'
                : o.whole
                  ? 'Watershed ' + (o.strict ? '< ' : '≤ ') + o.whole + '%'
                  : o.group
                    ? 'Combined units ≤ ' + o.group[1] + '%'
                    : 'Unit limits only'
            }
          >
            <div className="mt-2 space-y-1.5">
              {checks.limits.length > 0 && <p>{checks.limits.join(' · ')}</p>}
              {checks.reminders.map((t) => (
                <p key={t}>{t}</p>
              ))}
              <a className="inline-block underline" href={orderLink(o)} target="_blank" rel="noreferrer">
                {o.provision} · effective {sourceOf(o).effectiveOn} · PDF
              </a>
            </div>
          </DisclosureRow>
        )
      })}
      <p className={muted}>
        This selection is incomplete. Community water supply, fish habitat and a designated fisheries-sensitive
        watershed are separate checks. No province-wide percentage is assumed.{' '}
        <a className="underline" href="https://www.env.gov.bc.ca/wld/frpa/fsw/approved.html">
          Provincial orders
        </a>
      </p>
    </SidebarSection>
  )
}
function Workbench(opened: Opened<typeof ECA_TOOL>) {
  const workspace = useStepWorkspace(ECA_TOOL, opened)
  const navigate = useNavigate()
  const [showMap, toggleMap] = useAtom(showMapAtom)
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
  const planned = useMemo(
    () => (basin && settings.alongside ? plannedIn(basin, block?.others) : []),
    [basin, block, settings.alongside],
  )
  const projection = basin && projectClearing(basin, settings, mapped, block?.year, planned)
  const applied = (candidate: PlanBlock) =>
    block?.name === candidate.name &&
    block.year === candidate.year &&
    block.schedule === candidate.schedule &&
    shapeSignature(block.geometry) === shapeSignature(candidate.geometry)
  function select(i: number) {
    choose(i)
    set({ years: myDefaults().assume.recovery, fire: 100, proposal: 0, target: null, alongside: true })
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
  const picker = {
    value: String(index),
    onValueChange: (value: string) => select(Number(value)),
    options: [
      ...((input && (result || index < 0)) || !snapshots?.length
        ? [{ value: '-1', label: result?.name ?? 'Choose a boundary' }]
        : []),
      ...(snapshots ?? []).map((b, i) => ({
        value: String(i),
        label: `${b.name} · ${ha(b.ha)}${block ? ' · Snapshot' : ''}`,
      })),
    ],
  }
  const recovery = {
    min: 1,
    max: 200,
    value: settings.years,
    onValueChange: (years: number) => set({ ...settings, years }),
  }
  const assessed = basin && projection && { basin, block, planned, projection }
  const waiting = history.waiting
    ? 'Reading and clipping harvest and fire history…'
    : 'Choose an assessment boundary, or use a block from your plan.'
  function runCommand(id: EcaCommand) {
    if (id === 'export' && assessed) exportEca(assessed, settings)
    else if (id === 'basemap') toggleMap(!showMap)
    else if (id === 'legalReview') navigate(LEGAL_REVIEW)
    else if (id === 'licence') window.open(LICENCE, '_blank', 'noopener')
    else if (id === 'findWatersheds' && input) {
      workspace.showStep('watershed')
      search(input)
    }
  }
  return (
    <StepWorkspace
      state={workspace}
      back={<ForestryBackLink />}
      place={basin?.name}
      status={projection?.valid ? `ECA ${pct(projection.now.before)} → ${pct(projection.now.percent)}` : undefined}
      widgets={{
        basinPicker: <StyledSelect aria-label="Assessment boundary" className="h-7 w-64 text-xs" {...picker} />,
        recoveryField: <NumberField label="Full recovery" hideLabel unit="yr" className="w-28" {...recovery} />,
      }}
      states={{
        export: { disabled: !projection?.valid, reason: 'Choose a watershed and a clearing that fits it first.' },
        findWatersheds: { disabled: !input || nearby.waiting, reason: 'Use a block from your plan first.' },
        basemap: { pressed: showMap },
      }}
      presentations={{ export: { captionFrom: 'lg', emphasis: 'primary' } }}
      onCommand={runCommand}
      stepStatus={{ watershed: basin ? 'done' : 'todo', scenario: projection?.valid ? 'done' : 'todo' }}
      steps={{
        watershed: (
          <>
            <SidebarSection title="Assessment boundary" className={stack}>
              <FormField label="Boundary">
                <StyledSelect {...picker} />
              </FormField>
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
              {index < 0 && history.waiting && (
                <p role="status">
                  Reading and clipping harvest and fire history…{' '}
                  <Button variant="outline" onClick={() => load(Atom.Interrupt)}>
                    Cancel
                  </Button>
                </p>
              )}
              {error && <InlineAlert tone="error">{error}</InlineAlert>}
            </SidebarSection>
            {input && (
              <SidebarSection
                title={
                  requested ? 'Search DataBC' : `${block ? 'Proposed block' : 'Upstream catchment'} · ${input.name}`
                }
                className={stack}
              >
                <p className={muted}>
                  Search sends the bounding box and matched forestry watershed IDs to DataBC for fisheries-sensitive and
                  community watersheds and named basins up to stream order 5. Reading history requests public cutblocks
                  and fire perimeters around the boundary. No plan names are sent.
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
                      {places.matches.length} overlapping {places.matches.length === 1 ? 'boundary' : 'boundaries'}{' '}
                      returned. Check every relevant scale. A missing match does not establish absence.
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
              </SidebarSection>
            )}
          </>
        ),
        scenario: assessed ? (
          <Scenario key={assessed.basin.name} {...assessed} />
        ) : (
          <SidebarSection title="Harvest scenario">
            <p className={muted}>{waiting}</p>
          </SidebarSection>
        ),
        orders: <Orders />,
        about: (
          <>
            <SidebarSection title="Data, assumptions and limitations" className={stack}>
              <p>
                For each year, divide unrecovered equivalent hectares by the whole basin area, including non-harvestable
                land. The latest event takes priority where polygons overlap, with harvest first for ties. The 40-year
                linear default is an editable scenario, not the Omineca monitoring method.
              </p>
              <p>
                BC consolidated cutblocks and historical fire perimeters, 1926–2026. Full cutblock footprints and fire
                bounds can overstate disturbance. The ECA figures leave out actual stand height, fire severity, insects,
                road clearings, partial retention and other land uses. Check current inventory, recovery curves and
                coverage before relying on them.
              </p>
              <p>
                Room left is arithmetic on this scenario: hectares that would keep the figure inside the limit. It is
                not available timber or an authorization, and other operators’ plans are not in it.
              </p>
              <p>
                Roads and snow is read on a click. Road density and stream crossings use the classes of the province’s
                2020 watershed protocol, from mapped roads and streams. The snow weighting is the 1995 guidebook’s,
                which later guidance leaves to a hydrologist.
              </p>
              <p>
                Seebach uses mapped fisheries-sensitive units. Bouchie uses the Freshwater Atlas named boundary. Troll
                is a designated community watershed. Example areas were measured in BC Albers before simplifying the
                displayed polygons. Block overlaps with examples are approximate.
              </p>
              <a className="underline" href={LICENCE}>
                Contains information licensed under the Open Government Licence – British Columbia
              </a>
            </SidebarSection>
            <SidebarSection title="Try a watershed check in Block planning" className={stack}>
              <p className={muted}>
                Download a test rectangle and use Blocks → Import blocks in a practice plan. In Review → Land → On this
                ground, read the selected footprint. These shapes illustrate real mapped features and represent no
                proposed operations.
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
            </SidebarSection>
          </>
        ),
      }}
      views={{
        map: (
          <TilePane title={basin?.name ?? 'Watershed map'} actions={basin && <ColourByControl />}>
            {() =>
              basin ? (
                <BasinMap
                  key={basin.name}
                  basin={basin}
                  block={block}
                  planned={planned}
                  year={projection?.year ?? HISTORY_YEAR}
                  recovery={settings}
                />
              ) : (
                <p className={'p-3 ' + muted}>{waiting}</p>
              )
            }
          </TilePane>
        ),
        recovery: (
          <TilePane title="Equivalent clearcut area">
            {() =>
              assessed ? (
                <Recovery {...assessed} settings={settings} onTarget={() => workspace.showStep('scenario')} />
              ) : (
                <p className={'p-3 ' + muted}>{waiting}</p>
              )
            }
          </TilePane>
        ),
      }}
      sheet={{ snapTo: basin ? 'collapsed' : 'full', snapKey: basin?.name ?? 'none' }}
      offer={
        <PlanBlockOffer
          action="Use this block"
          automatic
          detail="Finds the watersheds this block is in, picks one and reads its harvest and fire history. The block's bounding box is sent to DataBC. You can choose another boundary after."
          onUse={({ name, geometry, schedule, scheduleId, year, others, schedules }) => {
            search(Atom.Reset)
            load(Atom.Reset)
            select(0)
            const next: Transfer = { kind: 'block', name, geometry, schedule, scheduleId, year, others, schedules }
            transfer(next)
            search(next)
            setArrived(next)
          }}
          applied={applied}
          headline={() => projection && `ECA ${share(projection.now.before)} → ${share(projection.now.percent)}`}
          result={(candidate) =>
            basin && applied(candidate) && projection?.valid && projection.year === candidate.year
              ? `${basin.name} (${basin.source ? 'DataBC' : 'snapshot'}) · ${projection.year} ECA ${pct(projection.now.before)} → ${pct(projection.now.percent)} · ${ha(projection.proposal)} in basin${planned.length ? ` · with ${planned.length} other ${planned.length === 1 ? 'block' : 'blocks'} in the plan` : ''} · ${settings.years} yr recovery · ${settings.fire}% fire effect`
              : null
          }
        />
      }
    />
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
        [groundWorkerAtom, groundWorker],
        [settingsAtom, { years: myDefaults().assume.recovery, fire: 100, proposal: 0, target: null }],
        [transferAtom, input],
        [choiceAtom, input?.kind === 'basin' ? -1 : 0],
      ]}
    >
      <StepToolGate tool={ECA_TOOL}>{(opened) => <Workbench {...opened} />}</StepToolGate>
    </ToolState>
  )
}
