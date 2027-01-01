import { FigureMenu } from '@/components/FigureMenu'
import { profilePlotFigure } from '@/lib/plotExport'
import { useMemo, type ReactNode } from 'react'
import { CableCar, ChevronLeft, ChevronRight, Eye, Snowflake } from 'lucide-react'
import { TrailProfile } from '@/components/map/TrailProfile'
import { Button } from '@/components/ui/button'
import { KeyValueRows } from '@/components/ui/map-panels'
import { StatGroup, type StatItem } from '@/components/ui/stat-group'
import { formatNumber } from '@/lib/format'
import { useTheme } from '@/lib/theme/ThemeProvider'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import { RatingBadge } from './RatingBadge'
import { NordicTrailDetail } from './NordicPanel'
import { SunToday } from './SunToday'
import { reportDate, reportedState, runClosed, type RunReport } from './runReport'
import {
  areaHectares,
  AREA_LABELS,
  byRange,
  itemProfile,
  connections,
  hardestRating,
  liftLabel,
  lineNoun,
  mostlyInside,
  skiHillPlace,
  steepestPart,
  pointAlong,
  ratingLabel,
  ringHectares,
  rise,
  trailKind,
  type SkiHill,
  metres,
  type SkiItem,
} from './skiHill'

const heights = (low: number, high: number) => `${formatNumber(Math.round(low))} to ${formatNumber(Math.round(high))} m`
const extent = (points: readonly GroundPoint[]) => {
  const all = points.map((p) => p[2])
  return { low: Math.min(...all), high: Math.max(...all) }
}

function Links({
  label,
  items,
  report = null,
  onSelect,
}: {
  label: string
  items: SkiItem[]
  report?: RunReport | null
  onSelect: (id: string) => void
}) {
  if (!items.length) return null
  return (
    <div>
      <p className="mb-1.5 text-xs text-muted-foreground">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <Button key={item.id} size="sm" variant="outline" onClick={() => onSelect(item.id)}>
            {item.type === 'run' && (
              <RatingBadge
                rating={hardestRating(item.run)}
                closed={runClosed(item.run, report)}
                className="size-3.5"
                spoken
              />
            )}
            {item.title}
          </Button>
        ))}
      </div>
    </div>
  )
}

/** Whether a lift runs in summer, only as far as the resort's own page says. */
function SummerLift({ hill: { summerLifts }, open }: { hill: SkiHill; open: boolean }) {
  if (!summerLifts || !open) return 'Not known to run'
  return (
    <a href={summerLifts.source} target="_blank" rel="noreferrer" className="underline underline-offset-2">
      Open in {summerLifts.year}, by the resort’s page
    </a>
  )
}

/** What is known about the chosen run, lift, area or hill. The phone's card and the sidebar show the same. */
export function SkiItemDetail({
  item,
  hill,
  report,
  horizonUrl,
  byId,
  onSelect,
  onCursor,
  onRide,
  onWatch,
  nordicColours,
}: {
  item: SkiItem
  hill: SkiHill
  report: RunReport | null
  horizonUrl: string
  byId: ReadonlyMap<string, SkiItem>
  onSelect: (id: string) => void
  onCursor: (at: [number, number] | null) => void
  /** Given where the hill can be ridden. */
  nordicColours?: ReactNode
  onRide?: () => void
  /** Opens the ride on this run with the rider going down it by themselves. */
  onWatch?: () => void
}) {
  const { resolvedTheme, forcedTheme } = useTheme()
  const profile = useMemo(() => itemProfile(item), [item])
  const place = useMemo(() => skiHillPlace(hill), [hill])

  const chart = profile && (
    <FigureMenu
      build={() => {
        const { samples, distance, color } = profile
        const points = samples.map((y, i) => ({ x: (distance * i) / Math.max(samples.length - 1, 1), y }))
        return profilePlotFigure('Elevation profile', 'Height', points, { color, grades: true, ends: true })
      }}
    >
      <TrailProfile
        key={item.id}
        samples={profile.samples}
        distance={profile.distance}
        dark={(forcedTheme ?? resolvedTheme) === 'dark'}
        color={profile.color}
        onScrub={async (reading) => onCursor(reading ? pointAlong(profile.line, reading.fraction) : null)}
      />
    </FigureMenu>
  )
  if (item.type === 'run' && item.run.nordicTrail && hill.nordicReport) {
    return (
      <NordicTrailDetail
        trail={item.run.nordicTrail}
        report={hill.nordicReport}
        distance={profile?.distance}
        osmExtraM={item.run.osmExtraM}
        colours={nordicColours}
      >
        {chart}
      </NordicTrailDetail>
    )
  }

  let stats: StatItem[]
  let rows: Array<{ label: string; value: ReactNode }> = []
  let links: ReactNode = null
  if (item.type === 'run') {
    const { run } = item
    const steep = run.steepestGrade != null && profile ? steepestPart(profile.line) : null
    stats = byRange(hill)
      ? [
          { label: hill.season || hill.nordicWays ? 'Length' : 'Section length', value: metres(run.lengthM) },
          { label: 'Elevation range', value: rise(run.topM - run.bottomM) },
        ]
      : [
          { label: 'Length', value: metres(run.lengthM) },
          { label: 'Drop', value: rise(run.dropM) },
          { label: 'Average grade', shortLabel: 'Average', value: `${run.averageGrade}%` },
          {
            label: 'Steepest 100 m',
            shortLabel: 'Steepest',
            value: run.steepestGrade == null ? '–' : `${run.steepestGrade}%`,
          },
        ]
    rows = [
      ...(hill.nordicReport ? [{ label: 'Status', value: 'Unreported · OpenStreetMap' }] : []),
      ...(report ? [{ label: `Resort report, ${reportDate(report)}`, value: reportedState(run, report) }] : []),
      ...(hill.season ? [{ label: 'Kind', value: trailKind(run.use) }] : []),
      ...(run.oneWay ? [{ label: 'Direction', value: 'One way, as mapped' }] : []),
      { label: 'Elevation', value: heights(run.bottomM, run.topM) },
      ...(steep && profile
        ? [
            {
              label: 'Steepest part',
              value: (
                <button
                  type="button"
                  className="underline underline-offset-2"
                  title="Mark it on the map"
                  onClick={() => onCursor(pointAlong(profile.line, steep.middle))}
                >
                  {steep.fromM < 10 ? 'At the top' : `${metres(steep.fromM)} from the top`}
                </button>
              ),
            },
          ]
        : []),
      ...(mostlyInside(item.points, hill.boundary)
        ? []
        : [{ label: 'Boundary', value: 'Outside the mapped boundary' }]),
      ...(run.slow ? [{ label: 'Slow zone', value: 'On the resort’s trail map' }] : []),
      ...(run.gladed ? [{ label: 'Trees', value: 'Gladed' }] : []),
      ...(run.groomed === false ? [{ label: 'Grooming', value: 'Not groomed' }] : []),
      ...(run.groomed ? [{ label: 'Grooming', value: 'Groomed' }] : []),
      ...(run.parts.some((part) => part.lit)
        ? [
            {
              label: 'Lighting',
              value: run.parts.every((part) => part.lit) ? 'Lit after dark' : 'Partly lit after dark',
            },
          ]
        : []),
    ]
    links = (
      <Links
        label={hill.season ? 'Lifts with their top beside it' : 'Lifts that reach it'}
        items={connections(item, hill, byId)}
        onSelect={onSelect}
      />
    )
  } else if (item.type === 'lift') {
    const { lift } = item
    stats = [
      { label: 'Length', value: metres(lift.lengthM) },
      { label: 'Climb', value: rise(lift.topM - lift.bottomM) },
    ]
    rows = [
      { label: 'Type', value: liftLabel(lift) },
      ...(lift.rideMinutes
        ? [{ label: 'Ride', value: `About ${formatNumber(Math.round(lift.rideMinutes))} min` }]
        : []),
      ...(lift.perHour ? [{ label: 'Capacity', value: `${formatNumber(lift.perHour)} people an hour` }] : []),
      ...(hill.season ? [{ label: 'In summer', value: <SummerLift hill={hill} open={!!lift.summer} /> }] : []),
      ...(!lift.runs.length && !hill.season ? [{ label: 'Descent', value: 'No runs mapped from the top' }] : []),
      { label: 'Elevation', value: heights(lift.bottomM, lift.topM) },
    ]
    links = (
      <Links
        label={hill.season ? 'Trails beside the top' : 'Runs from the top'}
        items={connections(item, hill, byId)}
        report={report}
        onSelect={onSelect}
      />
    )
  } else {
    const { low, high } = extent(item.points)
    stats = [
      {
        label: 'Area',
        value: `${formatNumber(item.type === 'area' ? areaHectares(item.area) : ringHectares(item.points), { maximumFractionDigits: 0 })} ha`,
      },
      { label: 'Height range', value: rise(high - low) },
    ]
    rows =
      item.type === 'area'
        ? [
            { label: 'Type', value: AREA_LABELS[item.area.kind] },
            ...(item.area.rating ? [{ label: 'Rating', value: ratingLabel(item.area.rating) }] : []),
            { label: 'Edge elevation', value: heights(low, high) },
          ]
        : [
            { label: 'Edge elevation', value: heights(low, high) },
            {
              label: `${lineNoun(hill)[0].toUpperCase()}${lineNoun(hill).slice(1)}s`,
              value: formatNumber(hill.runs.length),
            },
            ...(!hill.lifts.length ? [] : [{ label: 'Lifts', value: formatNumber(hill.lifts.length) }]),
          ]
  }

  return (
    <div className="space-y-3">
      <StatGroup items={stats} variant="tiles" size="sm" columns={stats.length === 4 ? 4 : 2} aria-label="Figures" />
      {chart}
      {profile && hill.nordicWays && item.type === 'run' && item.run.lengthM - profile.distance > 5 && (
        <p className="text-xs text-muted-foreground">
          The profile follows the longest continuous section, {metres(profile.distance)}.
        </p>
      )}
      {profile && !hill.season && !(item.type === 'run' && hill.nordicWays && item.run.parts.length > 1) && (
        <SunToday url={horizonUrl} id={item.id} hill={place} />
      )}
      <KeyValueRows rows={rows} />
      {links}
      {item.type === 'run' && onRide && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={onRide}>
            <Snowflake className="size-4" aria-hidden="true" />
            Ride this run
          </Button>
          {onWatch && (
            <Button size="sm" variant="outline" onClick={onWatch}>
              <Eye className="size-4" aria-hidden="true" />
              Watch this run
            </Button>
          )}
        </div>
      )}
      {item.type === 'lift' && onRide && (
        <Button size="sm" onClick={onRide}>
          <CableCar className="size-4" aria-hidden="true" />
          Ride up
        </Button>
      )}
    </div>
  )
}

export function StepButtons({ onStep }: { onStep: (by: 1 | -1) => void }) {
  return (
    <div className="flex gap-1.5">
      <Button size="sm" variant="outline" onClick={() => onStep(-1)}>
        <ChevronLeft className="size-4" aria-hidden="true" />
        Previous
      </Button>
      <Button size="sm" variant="outline" onClick={() => onStep(1)}>
        Next
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}
