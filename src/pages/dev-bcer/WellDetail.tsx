import { useMemo, useState } from 'react'
import { CheckCircle2, Circle, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert, KeyValueRows } from '@/components/ui/map-panels'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { AppSelect } from '@/components/ui/select'
import { StatGroup } from '@/components/ui/stat-group'
import { TabBar } from '@/components/ui/tab-bar'
import {
  GAS_ANALYSIS_LABELS,
  GAS_UNIT_LABELS,
  GAS_UNIT_OPTIONS,
  LIQUID_UNIT_LABELS,
  cleanText,
  condensate,
  coverage,
  daysOnProduction,
  declineMetrics,
  formatDateCode,
  formatMonth,
  formatValue,
  fracTypeRows,
  fracsReported,
  gasComposition,
  gasExtremes,
  gasFlags,
  gasRecord,
  latestFiscalYear,
  latestGasSample,
  liquidUnit,
  monthlyDaily,
  monthlyGas,
  oil,
  operatorLeaders,
  orientationLabel,
  payZoneSummary,
  peerSet,
  percentile,
  similarWells,
  timeline,
  wellTitle,
  yearlyDaily,
  yearlyGas,
} from '@/lib/bcer/data'
import { loadWellDetail, useBcerResource } from '@/lib/bcer/load'
import type { BcerGasUnit, BcerWell, BcerWellDetail } from '@/lib/bcer/types'
import { ColumnChart, GroupedColumnChart, Panel, RankedChart, SeriesChart } from './charts'
import type { BcerNav } from './nav'
import { RecordTable } from './RecordTable'

const SECTIONS = [
  { value: 'overview', label: 'Overview' },
  { value: 'production', label: 'Production' },
  { value: 'analytics', label: 'Peers & decline' },
  { value: 'completions', label: 'Completions' },
  { value: 'gas', label: 'Gas analysis' },
  { value: 'drilling', label: 'Drilling' },
  { value: 'casings', label: 'Casings' },
  { value: 'payZones', label: 'Pay zones' },
  { value: 'abandonment', label: 'Abandonment' },
] as const

type Section = (typeof SECTIONS)[number]['value']

const GAS_COLOR = '#10b981'
const DAILY_COLOR = '#f59e0b'

function LinkButton({ children, onClick }: { children: string; onClick: () => void }) {
  return (
    <button type="button" className="text-primary underline-offset-2 hover:underline" onClick={onClick}>
      {children}
    </button>
  )
}

export function WellDetail({
  waNum,
  wells,
  unit,
  onUnitChange,
  nav,
  dataCurrentTo,
}: {
  waNum: number
  wells: readonly BcerWell[]
  unit: BcerGasUnit
  onUnitChange: (unit: BcerGasUnit) => void
  nav: BcerNav
  dataCurrentTo?: string
}) {
  const detail = useBcerResource(`well-${waNum}`, () => loadWellDetail(waNum))
  const [section, setSection] = useState<Section>('overview')

  if (detail.loading) return <ListState loading />
  if (detail.error)
    return (
      <InlineAlert tone="error" title="Could not load this well">
        {detail.error}
        <Button variant="outline" size="sm" className="ml-2" onClick={detail.retry}>
          Retry
        </Button>
      </InlineAlert>
    )
  if (!detail.data) return <EmptyHint>WA {waNum} has no detail record in the BCER export.</EmptyHint>

  const well = detail.data
  const overview = well.overview
  const fracs = fracsReported(well.fracSummary)
  const fracReported = (fracs ?? 0) > 0 || well.fracDescriptions.length > 0

  return (
    <article aria-label={`Well ${waNum}`} className="min-w-0 space-y-3">
      <header className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-primary">WA {overview.waNum}</p>
            <h2 className="mt-0.5 text-xl font-semibold leading-tight">{wellTitle(overview)}</h2>
            <p className="mt-1 flex flex-wrap gap-x-1.5 text-sm text-muted-foreground">
              {overview.operatorId ? (
                <LinkButton onClick={() => nav.operator(overview.operatorId)}>
                  {cleanText(overview.operator) || 'Unknown operator'}
                </LinkButton>
              ) : (
                <span>{cleanText(overview.operator) || 'Unknown operator'}</span>
              )}
              <span aria-hidden="true">·</span>
              {overview.areaCode != null ? (
                <LinkButton onClick={() => nav.area(overview.areaCode)}>
                  {cleanText(overview.areaDesc) || 'Area'}
                </LinkButton>
              ) : (
                <span>{cleanText(overview.areaDesc) || 'Unknown area'}</span>
              )}
              <span aria-hidden="true">·</span>
              {overview.formCode != null ? (
                <LinkButton onClick={() => nav.formation(overview.formCode)}>
                  {cleanText(overview.formDesc) || 'Formation'}
                </LinkButton>
              ) : (
                <span>{cleanText(overview.formDesc) || 'Unknown formation'}</span>
              )}
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
              <span className="rounded-full border px-2 py-0.5">{orientationLabel(overview.orientation)}</span>
              {overview.wellClassification && (
                <span className="rounded-full border px-2 py-0.5">{overview.wellClassification}</span>
              )}
              <span
                className={`rounded-full border px-2 py-0.5 ${fracReported ? 'border-primary/40 bg-primary/10 text-primary' : ''}`}
              >
                {fracReported ? 'Fracture treatment reported' : 'No fracture treatment reported'}
              </span>
              {dataCurrentTo && <span className="rounded-full border px-2 py-0.5">Data to {dataCurrentTo}</span>}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              Gas units
              <AppSelect
                value={unit}
                onValueChange={(value) => onUnitChange(value as BcerGasUnit)}
                options={GAS_UNIT_OPTIONS}
                triggerClassName="h-8 rounded-md text-xs"
              />
            </label>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="size-3.5" aria-hidden="true" />
              Print
            </Button>
          </div>
        </div>
        <StatGroup
          className="mt-3 grid-cols-[repeat(auto-fit,minmax(9rem,1fr))]"
          variant="tiles"
          size="sm"
          items={[
            { label: '3-yr gas (000 m³)', wrapLabel: true, value: formatValue(overview.gasProd3Yr, 1) },
            { label: '5-yr gas (000 m³)', wrapLabel: true, value: formatValue(overview.gasProd5Yr, 1) },
            { label: 'Spud', value: formatMonth(overview.spudMon), compact: true },
            { label: 'Rig release', value: formatMonth(overview.rigRelMon), compact: true },
            { label: 'First production', value: formatMonth(overview.firstProdMon), compact: true },
            { label: 'Measured depth (m)', wrapLabel: true, value: formatValue(overview.totalMDepth, 1) },
            { label: 'True vertical depth (m)', wrapLabel: true, value: formatValue(overview.maxTvDepth, 1) },
            { label: 'Fracs reported', value: formatValue(fracs, 0) },
          ]}
        />
      </header>

      <div className="rounded-xl border bg-card p-3">
        <TabBar
          value={section}
          options={SECTIONS}
          onChange={setSection}
          label="Well detail sections"
          idPrefix="bcer-well"
          variant="underline"
          className="mb-3"
        />
        <div role="tabpanel" id={`bcer-well-panel-${section}`} aria-labelledby={`bcer-well-tab-${section}`}>
          {section === 'overview' && <OverviewSection well={well} unit={unit} />}
          {section === 'production' && <ProductionSection well={well} unit={unit} />}
          {section === 'analytics' && <AnalyticsSection well={well} wells={wells} nav={nav} />}
          {section === 'completions' && (
            <div className="space-y-3">
              <Panel title="Frac summary">
                <RecordTable
                  rows={well.fracSummary}
                  label="Frac summary"
                  empty="No frac summary rows."
                  fileName={`well-${waNum}-frac-summary`}
                />
              </Panel>
              <Panel title="Frac descriptions">
                <RecordTable
                  rows={well.fracDescriptions}
                  label="Frac descriptions"
                  empty="No frac descriptions."
                  fileName={`well-${waNum}-frac-descriptions`}
                  maxHeight="max-h-[32rem]"
                />
              </Panel>
            </div>
          )}
          {section === 'gas' && <GasSection well={well} />}
          {section === 'drilling' && (
            <div className="space-y-3">
              <Panel title="Drilling events">
                <RecordTable
                  rows={well.drillingEvents}
                  label="Drilling events"
                  empty="No drilling event rows."
                  fileName={`well-${waNum}-drilling-events`}
                />
              </Panel>
              <Panel title="Directional survey">
                <RecordTable
                  rows={well.directionalSurvey}
                  label="Directional survey"
                  empty="No directional survey rows."
                  fileName={`well-${waNum}-directional-survey`}
                  maxHeight="max-h-[32rem]"
                />
              </Panel>
            </div>
          )}
          {section === 'casings' && (
            <Panel title="Casings">
              <RecordTable
                rows={well.casings}
                label="Casings"
                empty="No casing rows."
                fileName={`well-${waNum}-casings`}
              />
            </Panel>
          )}
          {section === 'payZones' && (
            <Panel title="Pay zones">
              <RecordTable
                rows={well.payZones}
                label="Pay zones"
                empty="No pay zone rows."
                fileName={`well-${waNum}-pay-zones`}
              />
            </Panel>
          )}
          {section === 'abandonment' && (
            <Panel title="Abandonment">
              <RecordTable
                rows={well.abandonment}
                label="Abandonment"
                empty="No abandonment rows."
                fileName={`well-${waNum}-abandonment`}
              />
            </Panel>
          )}
        </div>
      </div>
    </article>
  )
}

function OverviewSection({ well, unit }: { well: BcerWellDetail; unit: BcerGasUnit }) {
  const overview = well.overview
  const latest = latestFiscalYear(well.fiscalYearSeries)
  const pay = payZoneSummary(well.payZones)
  const liquids = LIQUID_UNIT_LABELS[liquidUnit(unit)]
  const gasLabel = GAS_UNIT_LABELS[unit]
  const range = ([max, min]: [number | null, number | null]) =>
    max === null && min === null ? '—' : `${formatValue(max)} / ${formatValue(min)}`

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Well summary">
        <KeyValueRows
          valueMaxWidth={null}
          rows={[
            { label: 'WA number', value: String(overview.waNum) },
            { label: 'Well name', value: wellTitle(overview) },
            { label: 'Operator', value: cleanText(overview.operator) || '—' },
            overview.operatorAbbr?.trim()
              ? { label: 'Operator abbreviation', value: overview.operatorAbbr.trim() }
              : null,
            overview.wellClassification ? { label: 'Classification', value: overview.wellClassification } : null,
            { label: 'UWI', value: (overview.uwiList ?? []).join(', ') || '—' },
            { label: 'Area', value: cleanText(overview.areaDesc) || '—' },
            { label: 'Formation', value: cleanText(overview.formDesc) || '—' },
            { label: 'Orientation', value: orientationLabel(overview.orientation) },
            {
              label: 'Surface location',
              value:
                overview.surfLat != null && overview.surfLon != null
                  ? `${overview.surfLat.toFixed(5)}, ${overview.surfLon.toFixed(5)}`
                  : '—',
            },
            overview.grid ? { label: 'Grid', value: overview.grid } : null,
          ]}
        />
      </Panel>
      <Panel title="Production snapshot" aside={latest?.fiscalYear ?? 'No fiscal-year rows'}>
        {latest ? (
          <StatGroup
            variant="tiles"
            size="sm"
            columns={2}
            items={[
              { label: `Gas (${gasLabel})`, value: formatValue(yearlyGas(latest, unit)) },
              { label: `Oil (${liquids})`, value: formatValue(oil(latest, unit)) },
              { label: `Condensate (${liquids})`, value: formatValue(condensate(latest, unit)) },
              { label: `Average daily (${gasLabel})`, value: formatValue(yearlyDaily(latest, unit)) },
            ]}
          />
        ) : (
          <EmptyHint>No fiscal-year production rows.</EmptyHint>
        )}
      </Panel>
      <Panel title="Location of activity">
        <RecordTable
          rows={well.activityLocations.map((row) => ({
            uwi_order: row.uwiOrder,
            uwi: row.uwi,
            area_code: row.areaCode,
            area_desc: row.areaDesc,
            form_code: row.formCode,
            form_desc: row.formDesc,
          }))}
          label="Location of activity"
          empty="No UWI activity rows."
        />
      </Panel>
      <Panel title="Pay zone snapshot">
        {pay ? (
          <KeyValueRows
            valueMaxWidth={null}
            rows={[
              { label: 'Deepest pay (top)', value: pay.topDepth === null ? '—' : `${formatValue(pay.topDepth, 1)} m` },
              { label: 'Pay type', value: pay.payType ?? '—' },
              { label: 'Porosity (max / min)', value: range(pay.porosity) },
              { label: 'Saturation (max / min)', value: range(pay.saturation) },
              { label: 'Lithology', value: pay.lithology ?? '—' },
            ]}
          />
        ) : (
          <EmptyHint>No pay zone rows.</EmptyHint>
        )}
      </Panel>
      <Panel title="Frac type summary">
        <RecordTable rows={fracTypeRows(well.fracSummary)} label="Frac type summary" empty="No frac summary rows." />
      </Panel>
      <Panel title="CO₂ and H₂S across all samples">
        <RecordTable
          rows={gasExtremes(well.gasAnalysis)}
          label="Gas extremes"
          labels={{ co2_max: 'CO₂ max', co2_min: 'CO₂ min', h2s_max: 'H₂S max', h2s_min: 'H₂S min' }}
          empty="No gas analysis rows."
        />
      </Panel>
      <Panel title="Most recent gas analyses" className="lg:col-span-2">
        <RecordTable
          rows={well.recentGasAnalysis.map(gasRecord)}
          label="Most recent gas analyses"
          labels={GAS_ANALYSIS_LABELS}
          empty="No gas analysis rows."
        />
      </Panel>
    </div>
  )
}

function ProductionSection({ well, unit }: { well: BcerWellDetail; unit: BcerGasUnit }) {
  const waNum = well.overview.waNum
  const gasLabel = GAS_UNIT_LABELS[unit]
  const liquids = LIQUID_UNIT_LABELS[liquidUnit(unit)]
  const monthly = well.productionSeries
    .filter((point) => point.gasVolumeKm3 !== null || point.avgDailyKm3 !== null)
    .map((point) => ({
      label: point.periodLabel,
      gas: monthlyGas(point, unit),
      daily: monthlyDaily(point, unit),
    }))
  const calendar = well.calendarYearSeries
    .filter((row) => row.gasKm3 !== null)
    .map((row) => ({ label: row.calendarYear, value: yearlyGas(row, unit) }))
  const fiscal = well.fiscalYearSeries
    .filter((row) => row.gasKm3 !== null)
    .map((row) => ({ label: row.fiscalYear, value: yearlyGas(row, unit) }))
  const liquidRows = well.fiscalYearSeries
    .filter((row) => row.oilM3 !== null || row.condensateM3 !== null)
    .map((row) => ({ label: row.fiscalYear, oil: oil(row, unit), condensate: condensate(row, unit) }))

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Monthly gas production" aside={gasLabel}>
          {monthly.length ? (
            <SeriesChart
              data={monthly}
              xKey="label"
              lines={[{ key: 'gas', name: 'Gas', color: GAS_COLOR }]}
              unit={gasLabel}
              label="Monthly gas production"
            />
          ) : (
            <EmptyHint>No monthly production.</EmptyHint>
          )}
        </Panel>
        <Panel title="Average daily gas" aside={`${gasLabel}/day`}>
          {monthly.length ? (
            <SeriesChart
              data={monthly}
              xKey="label"
              lines={[{ key: 'daily', name: 'Average daily', color: DAILY_COLOR }]}
              unit={`${gasLabel}/day`}
              label="Average daily gas by month"
            />
          ) : (
            <EmptyHint>No monthly production.</EmptyHint>
          )}
        </Panel>
        <Panel title="Calendar-year gas" aside={gasLabel}>
          {calendar.length ? (
            <ColumnChart data={calendar} color="#06b6d4" unit={gasLabel} label="Gas by calendar year" />
          ) : (
            <EmptyHint>No calendar-year production.</EmptyHint>
          )}
        </Panel>
        <Panel title="Fiscal-year gas" aside={gasLabel}>
          {fiscal.length ? (
            <ColumnChart data={fiscal} color="#0ea5e9" unit={gasLabel} label="Gas by fiscal year" angle={30} />
          ) : (
            <EmptyHint>No fiscal-year production.</EmptyHint>
          )}
        </Panel>
        <Panel title="Fiscal-year liquids" aside={liquids} className="lg:col-span-2">
          {liquidRows.length ? (
            <GroupedColumnChart
              data={liquidRows}
              bars={[
                { key: 'oil', name: `Oil (${liquids})`, color: '#eab308' },
                { key: 'condensate', name: `Condensate (${liquids})`, color: '#ef4444' },
              ]}
              unit={liquids}
              label="Oil and condensate by fiscal year"
            />
          ) : (
            <EmptyHint>No oil or condensate reported.</EmptyHint>
          )}
        </Panel>
      </div>
      <Panel title="Monthly detail" aside={`Gas ${gasLabel} · daily ${gasLabel}/day · days on production`}>
        <RecordTable
          rows={well.productionSeries
            .filter((point) => point.gasVolumeKm3 !== null || point.avgDailyKm3 !== null)
            .map((point) => ({
              month: point.periodLabel,
              month_on_production: point.periodIndex,
              gas: monthlyGas(point, unit),
              average_daily: monthlyDaily(point, unit),
              days_on_production: daysOnProduction(point.gasVolumeKm3, point.avgDailyKm3),
            }))}
          label="Monthly production"
          empty="No monthly production rows."
          fileName={`well-${waNum}-monthly-production`}
        />
      </Panel>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Fiscal years" aside={`Gas ${gasLabel} · liquids ${liquids}`}>
          <RecordTable
            rows={well.fiscalYearSeries.map((row) => ({
              fiscal_year: row.fiscalYear,
              gas: yearlyGas(row, unit),
              oil: oil(row, unit),
              condensate: condensate(row, unit),
              average_daily: yearlyDaily(row, unit),
              days_on_production: daysOnProduction(row.gasKm3, row.avgDailyKm3),
            }))}
            label="Fiscal-year production"
            empty="No fiscal-year rows."
            fileName={`well-${waNum}-fiscal-year`}
          />
        </Panel>
        <Panel title="Calendar years" aside={gasLabel}>
          <RecordTable
            rows={well.calendarYearSeries.map((row) => ({
              calendar_year: row.calendarYear,
              gas: yearlyGas(row, unit),
              average_daily: yearlyDaily(row, unit),
              days_on_production: daysOnProduction(row.gasKm3, row.avgDailyKm3),
            }))}
            label="Calendar-year production"
            empty="No calendar-year rows."
            fileName={`well-${waNum}-calendar-year`}
          />
        </Panel>
      </div>
    </div>
  )
}

function GasSection({ well }: { well: BcerWellDetail }) {
  const sample = latestGasSample(well.gasAnalysis)
  const composition = gasComposition(sample)
  const flags = gasFlags(sample)
  return (
    <div className="space-y-3">
      <Panel
        title="Gas composition, latest sample"
        aside={sample ? `Sampled ${formatDateCode(sample.sampleDate)}` : undefined}
      >
        {sample ? (
          <div className="grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <RankedChart
              data={composition.map((row) => ({
                key: row.component,
                label: row.component,
                value: row.value,
                color: row.color,
              }))}
              color="#10b981"
              label="Mole fractions of the latest gas sample"
              percent
            />
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5 text-xs">
                {flags.length ? (
                  flags.map((flag) => (
                    <span key={flag} className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5">
                      {flag}
                    </span>
                  ))
                ) : (
                  <span className="text-muted-foreground">No screening flags.</span>
                )}
              </div>
              <StatGroup
                variant="tiles"
                size="sm"
                columns={2}
                items={[
                  { label: 'Gas molecular weight', wrapLabel: true, value: formatValue(sample.molclrWtOfGas, 3) },
                  { label: 'C5 yield (mL/mol)', wrapLabel: true, value: formatValue(sample.c5MlMol, 3) },
                ]}
              />
              <p className="text-xs text-muted-foreground">
                Flags are the BCER viewer's screens: H₂S ≥ 0.01 %, CO₂ ≥ 2 %, helium ≥ 0.1 %, dry gas C1 ≥ 85 % with
                C6–C10 under 1 %, liquids-rich C6–C10 ≥ 2 % or C5 over 20 mL/mol.
              </p>
            </div>
          </div>
        ) : (
          <EmptyHint>No gas samples.</EmptyHint>
        )}
      </Panel>
      <Panel title="Every sample" aside="Mole fractions">
        <RecordTable
          rows={well.gasAnalysis.map(gasRecord)}
          label="Gas analysis"
          labels={GAS_ANALYSIS_LABELS}
          empty="No gas analysis rows."
          fileName={`well-${well.overview.waNum}-gas-analysis`}
          maxHeight="max-h-[32rem]"
        />
      </Panel>
    </div>
  )
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border bg-background p-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-base font-semibold tabular-nums">{value}</div>
      {note && <div className="text-xs text-muted-foreground">{note}</div>}
    </div>
  )
}

function AnalyticsSection({ well, wells, nav }: { well: BcerWellDetail; wells: readonly BcerWell[]; nav: BcerNav }) {
  const overview = well.overview
  const decline = useMemo(() => declineMetrics(well.productionSeries), [well.productionSeries])
  const peers = useMemo(() => peerSet(overview, wells), [overview, wells])
  const similar = useMemo(() => similarWells(overview, wells), [overview, wells])
  const areaWells = useMemo(
    () => wells.filter((item) => cleanText(item.areaDesc) && cleanText(item.areaDesc) === cleanText(overview.areaDesc)),
    [overview.areaDesc, wells],
  )
  const formationWells = useMemo(
    () => wells.filter((item) => cleanText(item.formDesc) && cleanText(item.formDesc) === cleanText(overview.formDesc)),
    [overview.formDesc, wells],
  )
  const curve = well.productionSeries
    .filter((row) => row.gasVolumeKm3 !== null || row.avgDailyKm3 !== null)
    .map((row) => ({ month: row.periodIndex, gas: row.gasVolumeKm3, daily: row.avgDailyKm3 }))
  const rank = (value: number | null) => (value === null ? '—' : `P${Math.round(value)}`)
  const p3 = percentile(
    overview.gasProd3Yr,
    peers.rows.map((item) => item.gasProd3Yr),
  )
  const p5 = percentile(
    overview.gasProd5Yr,
    peers.rows.map((item) => item.gasProd5Yr),
  )

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric
          label={`3-yr gas percentile`}
          value={rank(p3)}
          note={`${formatValue(overview.gasProd3Yr, 0)} 000 m³ vs ${peers.rows.length.toLocaleString('en-CA')} ${peers.label} wells`}
        />
        <Metric
          label="5-yr gas percentile"
          value={rank(p5)}
          note={`${formatValue(overview.gasProd5Yr, 0)} 000 m³ vs the same peers`}
        />
        <Metric
          label="Peak month"
          value={decline.peak ? `Month ${decline.peak.month}` : '—'}
          note={decline.peak ? `${formatValue(decline.peak.value, 1)} 000 m³` : undefined}
        />
        <Metric
          label="12-month decline"
          value={decline.decline12 === null ? '—' : `${formatValue(decline.decline12, 0)} %`}
          note={
            decline.retention12 === null ? undefined : `${formatValue(decline.retention12, 0)} % of peak at month 12`
          }
        />
      </div>
      <Panel title="Decline curve" aside="000 m³, months from first production">
        {curve.length ? (
          <>
            <SeriesChart
              data={curve}
              xKey="month"
              lines={[
                { key: 'gas', name: 'Monthly gas', color: GAS_COLOR },
                { key: 'daily', name: 'Average daily', color: DAILY_COLOR },
              ]}
              unit="000 m³"
              label="Decline curve"
              xLabel="Month from first production"
              formatX={(value) => `Month ${value}`}
              height={260}
            />
            <div className="mt-2 grid gap-2 sm:grid-cols-5">
              <Metric label="6-month cumulative" value={formatValue(decline.cum6, 0)} />
              <Metric label="12-month cumulative" value={formatValue(decline.cum12, 0)} />
              <Metric label="24-month cumulative" value={formatValue(decline.cum24, 0)} />
              <Metric label="36-month cumulative" value={formatValue(decline.cum36, 0)} />
              <Metric label="Month 24 gas" value={formatValue(decline.month24, 1)} />
            </div>
          </>
        ) : (
          <EmptyHint>No monthly production to fit a decline to.</EmptyHint>
        )}
      </Panel>
      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Similar wells" aside="Area, formation, orientation, operator, timing and output">
          {similar.length ? (
            <ul className="divide-y rounded-md border">
              {similar.map(({ well: item, score }) => (
                <li key={item.waNum}>
                  <button
                    type="button"
                    className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-muted/50"
                    onClick={() => nav.well(item.waNum)}
                  >
                    <span className="min-w-0">
                      <span className="block font-medium text-primary">WA {item.waNum}</span>
                      <span className="block truncate text-sm">{wellTitle(item)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {cleanText(item.areaDesc) || '—'} / {cleanText(item.formDesc) || '—'}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-xs tabular-nums">
                      <span className="block text-sm">{formatValue(item.gasProd3Yr, 0)}</span>
                      <span className="text-muted-foreground">match {formatValue(score, 0)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyHint>No comparable wells.</EmptyHint>
          )}
        </Panel>
        <Panel title="Data coverage">
          <ul className="grid grid-cols-2 gap-2 text-sm">
            {coverage(well).map((item) => (
              <li key={item.label} className="flex items-center gap-2 rounded-md border px-2.5 py-1.5">
                {item.ok ? (
                  <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Circle className="size-4 text-muted-foreground/50" aria-hidden="true" />
                )}
                <span className={item.ok ? '' : 'text-muted-foreground'}>
                  {item.label}
                  <span className="sr-only">{item.ok ? ': reported' : ': none'}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={`Top wells in ${cleanText(overview.areaDesc) || 'this area'}`} aside="3-yr gas, 000 m³">
          <RecordTable
            rows={[...areaWells]
              .sort((a, b) => b.gasProd3Yr - a.gasProd3Yr)
              .slice(0, 10)
              .map((item) => ({
                wa: item.waNum,
                well: wellTitle(item),
                operator: cleanText(item.operator),
                gas_3_yr: item.gasProd3Yr,
              }))}
            label="Top wells in the area"
            empty="No area wells."
          />
        </Panel>
        <Panel title={`Leading operators in ${cleanText(overview.areaDesc) || 'this area'}`} aside="3-yr gas, 000 m³">
          <RecordTable
            rows={operatorLeaders(areaWells, 10).map((item) => ({
              operator: item.operator,
              wells: item.count,
              gas_3_yr: item.gas,
            }))}
            label="Leading operators in the area"
            empty="No operators."
          />
        </Panel>
        <Panel title="Well timeline">
          <RecordTable rows={timeline(well)} label="Well timeline" empty="No dated events." maxHeight="max-h-96" />
        </Panel>
        <Panel title={`Top wells in ${cleanText(overview.formDesc) || 'this formation'}`} aside="3-yr gas, 000 m³">
          <RecordTable
            rows={[...formationWells]
              .sort((a, b) => b.gasProd3Yr - a.gasProd3Yr)
              .slice(0, 10)
              .map((item) => ({
                wa: item.waNum,
                well: wellTitle(item),
                area: cleanText(item.areaDesc),
                gas_3_yr: item.gasProd3Yr,
              }))}
            label="Top wells in the formation"
            empty="No formation wells."
          />
        </Panel>
      </div>
    </div>
  )
}
