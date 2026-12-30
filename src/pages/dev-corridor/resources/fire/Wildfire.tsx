import { usePictureLight } from '@/lib/theme/picture'
import { useMemo } from 'react'
import { RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MapCircleLayer, MapFillLayer } from '@/components/ui/map-layers'
import { mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useCurrentFires, useRegister } from '../state/web'
import { fireSeason, fireSizes, fmt, type Fire, type FireSize, type FireView, type Site } from '../model'
import { activeSites, asOf, snapshotAt } from './current'
import {
  locatorOpacity,
  locatorSource,
  locatorZoom,
  perimeterFilter,
  perimeterPaint,
  perimeterSites,
  perimeterSource,
  sameFire,
  type Perimeter,
} from './history'
import { includeSmaller, reportSites, seasonReports, seasonTotals, type FireSeason } from './reports'
import dated from './season.json'
import { corridorData } from '../../corridorData'

const incidentUrl = corridorData('resources/fires.json')
const smallIncidentUrl = corridorData('resources/fire/small-incidents.json')
const smallOutlineUrl = corridorData('resources/fire/small-outlines.json')
const seasonUrl = corridorData('resources/fire/reports-2026.json')
const perimeterUrl = corridorData('resources/fire/perimeters.json')

const empty: Perimeter[] = []

/** Read status only on entering Current or requesting a fresh list. Keep the last dated result on failure. */
export function useWildfire(view: FireView | null, year: number, requested: FireSize, omitted: string[]) {
  const current = view === 'current'
  const historical = view === 'incidents' || view === 'perimeters'
  const extend = historical && requested !== '100'
  const archive = useRegister<Perimeter[]>(historical ? perimeterUrl : null)
  const points = useRegister<Fire[]>(view === 'incidents' ? incidentUrl : null)
  const reports = useRegister<FireSeason>(view === 'season' ? seasonUrl : null)
  const smallerPoints = useRegister<Fire[]>(extend && view === 'incidents' ? smallIncidentUrl : null)
  const smallerOutlines = useRegister<Perimeter[]>(extend ? smallOutlineUrl : null)
  const principal = view === 'incidents' ? points : view === 'perimeters' ? archive : reports
  const supplement = view === 'incidents' ? smallerPoints : smallerOutlines
  // Continue displaying and labelling the complete ≥100 ha register while
  // a supplement loads or if it fails. Context outlines can fail independently.
  const size: FireSize = extend && supplement.data ? requested : '100'
  const outlineSize: FireSize = extend && smallerOutlines.data ? requested : '100'
  const incidents = useMemo(
    () => includeSmaller(points.data, smallerPoints.data, size, (row) => row[6]),
    [points.data, smallerPoints.data, size],
  )
  const records = useMemo(
    () => includeSmaller(archive.data, smallerOutlines.data, outlineSize, (row) => row[4]) ?? empty,
    [archive.data, smallerOutlines.data, outlineSize],
  )
  const read = useCurrentFires(current)
  const status = read.data ?? dated
  const snapshot = reports.data
  const all = useMemo(() => snapshot && seasonReports(snapshot), [snapshot])
  const totals = useMemo(() => all && seasonTotals(all, omitted), [all, omitted])
  const sites = useMemo(() => {
    if (view === 'perimeters') return perimeterSites(records, year)
    if (current) return activeSites(status)
    if (snapshot && all) return reportSites(all, snapshotAt(snapshot.asOf))
    return null
  }, [view, records, year, current, status, snapshot, all])
  return {
    size,
    outlineSize,
    requested,
    loading: principal.loading && !principal.data,
    missing: !!principal.error && !principal.data,
    problem: [principal, supplement, archive, smallerOutlines].find((r) => r.error),
    waiting: extend && !supplement.data ? (supplement.error ? 'failed' : 'loading') : null,
    archive,
    smallerOutlines,
    locators: view === 'perimeters' && archive.data ? smallerOutlines.data : null,
    incidents,
    records,
    snapshot,
    totals,
    sites,
    status,
    pending: current && read.loading,
    failed: !!read.error,
    refresh: read.retry,
  }
}

type FireState = ReturnType<typeof useWildfire>

type Compare = (view: 'incidents' | 'perimeters', feature: string) => void

/** A perimeter page only needs the other register for a selected outline. */
function RelatedFire({
  fire,
  site,
  year,
  fromOutline,
  compare,
}: {
  fire: FireState
  site: Site
  year: number
  fromOutline: boolean
  compare: Compare
}) {
  const points = useRegister<Fire[]>(fromOutline ? incidentUrl : null)
  const extra = useRegister<Fire[]>(fromOutline && fire.size !== '100' ? smallIncidentUrl : null)
  const sources = fromOutline ? [points, extra] : [fire.archive, fire.smallerOutlines]
  const failure = sources.find((s) => s.error && !s.data)
  if (failure)
    return (
      <p>
        Comparison unavailable.{' '}
        <Button variant="link" size="xs" onClick={failure.retry}>
          Retry comparison
        </Button>
      </p>
    )
  if (sources.some((s) => s.loading && !s.data)) return <p>Checking the other register…</p>
  const matches = sameFire(
    year,
    fromOutline ? site.name : site.id,
    fromOutline ? includeSmaller(points.data, extra.data, fire.size, (row) => row[6]) : null,
    fromOutline ? null : fire.records,
  )
  const label = fromOutline ? 'Incident' : 'Perimeter'
  if (!matches.length)
    return (
      <p>
        No {label.toLowerCase()} with this fire number and year at{' '}
        {fireSizes[fromOutline ? fire.size : fire.outlineSize]}.
      </p>
    )
  return (
    <div className="space-y-1">
      <p>Same fire number and year · areas may differ</p>
      {matches.map(({ id, area }) => (
        <Button
          key={id}
          size="xs"
          variant="outline"
          onClick={() => compare(fromOutline ? 'incidents' : 'perimeters', id)}
        >
          {label} · {fmt(area)} ha{matches.length > 1 && ' · ' + id}
        </Button>
      ))}
    </div>
  )
}

export function FireSwitch({ view, change }: { view: FireView; change: (next: FireView) => void }) {
  return (
    <SegmentedControl
      label="Wildfire register"
      className="rc-fire-topics"
      value={view}
      size="sm"
      options={[
        { value: 'incidents', label: 'Incidents' },
        { value: 'perimeters', label: 'Perimeters' },
        { value: 'season', label: fireSeason + ' so far', title: 'All sizes including fires marked Out' },
        { value: 'current', label: 'Current', title: 'Check reports with a status other than Out' },
      ]}
      onChange={change}
    />
  )
}

export function FireKey({
  view,
  year,
  fire,
  previous,
  toggle,
  resize,
  selected,
  compare,
}: {
  view: FireView
  year: number
  fire: FireState
  previous: boolean
  toggle: () => void
  resize: (size: FireSize) => void
  selected?: Site
  compare: Compare
}) {
  if (view === 'season') {
    const { snapshot, totals } = fire
    if (!snapshot || !totals) return null
    return (
      <div className="space-y-2 text-xs">
        <p>{snapshotAt(snapshot.asOf)}</p>
        <p className="rc-muted">
          All sizes, including fires marked Out. Filter by status below. Open Current to check the latest reports.
        </p>
        {totals.count > 0 && (
          <p>
            {fmt(totals.small)} under 10 ha · {fmt(totals.open)} still open at this date
          </p>
        )}
        {totals.missing > 0 && <p>{fmt(totals.missing)} without reported area.</p>}
        {totals.unlocated > 0 && <p>{fmt(totals.unlocated)} included in the totals without a mapped location.</p>}
      </div>
    )
  }
  if (view === 'current') {
    const { status, pending, failed, refresh } = fire
    const missing = status.active.length - (fire.sites?.length ?? 0)
    return (
      <div className="space-y-2 text-xs">
        <p className="rc-muted">All sizes, excluding reports marked Out. Choose a status to filter the locations.</p>
        <p>{asOf(status)}</p>
        {status.count !== undefined && (
          <p>
            {fmt(status.active.length)} of {fmt(status.count)} reports in {status.year} remained open in the saved
            snapshot.
          </p>
        )}
        {missing > 0 && <p>{missing} records lack usable locations.</p>}
        <p role="status">
          {pending
            ? 'Checking BC Wildfire Service…'
            : failed
              ? 'Refresh unavailable. The dated list remains visible.'
              : 'The time shows when the list was read. Conditions can change.'}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <Button size="xs" variant="outline" disabled={pending} onClick={refresh}>
            <RefreshCw size={13} />
            Refresh status
          </Button>
          <a
            href="https://wildfiresituation.nrs.gov.bc.ca/map"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            BC wildfire map
          </a>
        </div>
      </div>
    )
  }
  return (
    <div className="space-y-2 text-xs">
      {selected && year >= 1950 && (
        <RelatedFire fire={fire} site={selected} year={year} fromOutline={view === 'perimeters'} compare={compare} />
      )}
      <SegmentedControl
        label="Historical fire size"
        value={fire.requested}
        size="sm"
        options={(['100', '10', 'over10'] as const).map((value) => ({ value, label: fireSizes[value] }))}
        onChange={resize}
      />
      {fire.waiting && (
        <p role="status">
          {fire.waiting === 'loading' ? 'Loading smaller records.' : 'Smaller records unavailable.'} Showing {view} ≥100
          ha.
          {view === 'incidents' && fire.outlineSize !== '100' && ' Outlines ' + fireSizes[fire.outlineSize] + '.'}
        </p>
      )}
      <p className="rc-muted">
        {view === 'perimeters'
          ? 'Outlines show BCWS perimeters. Their reported areas can overlap. One fire can have several outlines.'
          : 'Circles show incidents. Size reflects reported area. Select an outline to read its separate perimeter record.'}
      </p>
      {fire.locators && (
        <p>
          <i aria-hidden="true" className="mr-1 inline-block size-2 rounded-full border border-current" />
          Rings locate {year} perimeters under 100 ha. Their size is fixed. Select a ring to zoom to the outline.
        </p>
      )}
      {view === 'incidents' && !fire.archive.data && (
        <p>{fire.archive.error ? 'Perimeters unavailable.' : 'Loading perimeters…'}</p>
      )}
      {view === 'incidents' && fire.archive.data && fire.size !== '100' && !fire.smallerOutlines.data && (
        <p>
          Outlines still show ≥100 ha.{' '}
          {fire.smallerOutlines.error ? 'Smaller outlines unavailable.' : 'Loading smaller outlines…'}
        </p>
      )}
      <p className="rc-muted">
        {year} is in colour. {previous && 'Grey shows up to five earlier years.'} Outlines are simplified for regional
        use.
      </p>
      <Button variant={previous ? 'secondary' : 'outline'} size="xs" aria-pressed={previous} onClick={toggle}>
        Previous five years
      </Button>
    </div>
  )
}

export function Perimeters({
  fire,
  year,
  omitted,
  previous,
  visible,
  interactive,
  selected,
  pick,
}: {
  fire: FireState
  year: number
  omitted: string[]
  previous: boolean
  visible: boolean
  interactive: boolean
  selected?: string
  pick: (id: string, year: number) => void
}) {
  const props = { year, omitted, previous, visible, interactive, selected, pick }
  return (
    <>
      {fire.archive.data && <PerimeterLayer {...props} records={fire.archive.data} />}
      {fire.archive.data && fire.smallerOutlines.data && fire.outlineSize !== '100' && (
        <PerimeterLayer {...props} records={fire.smallerOutlines.data} smaller={fire.outlineSize} />
      )}
      {fire.locators && <LocatorLayer {...props} records={fire.locators} smaller={fire.outlineSize} />}
    </>
  )
}

type PerimeterLayerProps = Omit<Parameters<typeof Perimeters>[0], 'fire'> & { records: Perimeter[]; smaller?: FireSize }

function LocatorLayer({ records, smaller, year, omitted, visible, interactive, selected, pick }: PerimeterLayerProps) {
  const data = useMemo(() => locatorSource(records), [records])
  const filter = useMemo(() => perimeterFilter(year, omitted, false, smaller === 'over10'), [year, omitted, smaller])
  const light = usePictureLight()
  return (
    <MapCircleLayer
      data={data}
      sourceKey="resource-fire-locators"
      layerOrder={2.75}
      pickPriority={1}
      filter={filter}
      visible={visible}
      maxZoom={locatorZoom}
      radius={3.5}
      color={light ? '#ffffff' : '#10212c'}
      opacity={0}
      strokeColor={['get', 'tint']}
      strokeWidth={1.5}
      strokeOpacity={locatorOpacity}
      selectedId={selected}
      selectionColor={light ? '#10283d' : '#ffffff'}
      hoverEnabled={interactive}
      hoverHtml={
        interactive
          ? (p) =>
              mapTooltipHtml({
                title: String(p.year) + ' · ' + String(p.code),
                subtitle: 'Perimeter location only',
                lines: [String(p.cause), fmt(Number(p.area)) + ' ha reported', 'Select to see the outline'],
              })
          : undefined
      }
      onFeatureClick={interactive ? (id, _, p) => pick(id, Number(p.year)) : undefined}
    />
  )
}

function PerimeterLayer({
  records,
  smaller,
  year,
  omitted,
  previous,
  visible,
  interactive,
  selected,
  pick,
}: PerimeterLayerProps) {
  const data = useMemo(() => perimeterSource(records), [records])
  const light = usePictureLight()
  const paint = useMemo(
    () => perimeterPaint(year, omitted, previous, smaller === 'over10', light),
    [year, omitted, previous, smaller, light],
  )
  return (
    <MapFillLayer
      data={data}
      sourceKey={smaller ? 'resource-fire-small' : 'resource-fire-perimeters'}
      layerOrder={smaller ? 2.4 : 2.5}
      pickPriority={-1}
      visible={visible}
      {...paint}
      lineOpacity={0.85}
      selectedId={selected}
      selectionColor={light ? '#10283d' : '#ffffff'}
      selectionWidth={2.5}
      hoverHtml={
        interactive
          ? (p) =>
              mapTooltipHtml({
                title: String(p.year) + ' · ' + String(p.code),
                subtitle: 'BCWS perimeter',
                lines: [String(p.cause), fmt(Number(p.area)) + ' ha reported'],
              })
          : undefined
      }
      onFeatureClick={interactive ? (id, _, p) => pick(id, Number(p.year)) : undefined}
    />
  )
}
