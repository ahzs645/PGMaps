import { useMemo, type ReactNode } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Building2, DoorOpen, MapPin, Toilet } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { CartesianChart } from '@/components/CartesianChart'
import { PageBackLink } from '@/components/dev/PageBackLink'
import { numberColumn, textColumn } from '@/components/map/tableColumns'
import { defineTableSource, useMapTable, useMapTableState } from '@/components/map/useMapTable'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { GraphKitHistogramPlot } from '@/components/ui/graphkit-histogram-plot'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint, ListState } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { StatGroup } from '@/components/ui/stat-group'
import { ToolPageHeader } from '@/components/ui/tool-page-header'
import { ValueHistogram } from '@/components/ui/value-histogram'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { histogram } from '@/lib/histogram'
import * as plots from '@/lib/plotExport'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import {
  figureTarget,
  linkProfile,
  statsMapUrl,
  type FigureTarget,
  type StatScope,
} from './dev-indoor-maps/campusStatsLink'
import { statTargets, type CampusStats, type GroupStat, type StatProfile } from './dev-indoor-maps/campusStatsTypes'
import {
  aTarget,
  cautions,
  climbText,
  distanceClasses,
  exitNote,
  figureTime,
  liftNote,
  metresText,
  paceNote,
  placeName,
  placeUse,
  profileName,
  roomId,
  roomNumber,
  sportNote,
  spreadOf,
  type DistanceClasses,
  type Reached,
  type Spread,
} from './dev-indoor-maps/campusStatsView'
import { storeyName, venueNames, venueOf, type Storey } from './dev-indoor-maps/mapFloors'
import { CampusFigures } from './dev-indoor-maps/figures/CampusFigures'
import { INDOOR_PATH } from './dev-indoor-maps/path'
import { campusStatsAtom } from './dev-indoor-maps/state/stats'
import { useDark } from './dev-indoor-maps/useDark'
import { WalkSummary } from './dev-indoor-maps/WalkSummary'

const measures = [
  { value: 'washroom', label: statTargets.washroom, icon: Toilet },
  { value: 'exit', label: statTargets.exit, icon: DoorOpen },
] as const
const routes = [
  { value: 'walk', label: profileName.walk },
  { value: 'nosteps', label: profileName.nosteps },
] as const

/** How far every room at UNBC is from a washroom and a way out. Each figure opens the campus map on what it shows. */
export default function DevIndoorStats() {
  useDocumentTitle('UNBC walking distances · PGMaps')
  return (
    <ToolState>
      <div className="mx-auto max-w-[1200px] space-y-4 pgmaps-toolbar-inset pb-12 pt-[var(--pgmaps-toolbar-top)] md:pt-8">
        <ToolPageHeader
          className="mb-0"
          back={<PageBackLink to={INDOOR_PATH + '?view=stats'} label="campus map" />}
          eyebrow="UNBC campus"
          eyebrowIcon={Building2}
          eyebrowClassName="text-muted-foreground"
          title="Walking distances"
          description="Compare mapped walks to washrooms and ways out. Open a room on the map to see its route."
          info={
            <span className="block space-y-2">
              <span className="block">Right-click or press and hold a chart to save the figure or its data.</span>
              <span className="block">{paceNote}</span>
              <span className="block">{liftNote}</span>
              <span className="block">{exitNote}</span>
            </span>
          }
        />
        <Figures />
      </div>
    </ToolState>
  )
}

function Figures() {
  const [params, setParams] = useSearchParams()
  const { data: stats, error, retry } = useRead(campusStatsAtom)
  const target = figureTarget(params) ?? 'washroom'
  const profile = linkProfile(params)
  function set(key: string, value?: string) {
    const next = new URLSearchParams(window.location.search)
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true, preventScrollReset: true })
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl
          label="Walk to"
          className="max-[360px]:[&_svg]:hidden max-[360px]:[&_button]:px-1.5"
          size="sm"
          options={measures}
          fullWidth={false}
          variant="solid"
          value={target}
          onChange={(value) => set('nearest', value === 'washroom' ? undefined : value)}
        />
        <SegmentedControl
          label="Route"
          size="sm"
          options={routes}
          fullWidth={false}
          value={profile}
          onChange={(value) => set('steps', value === 'walk' ? undefined : 'no')}
        />
      </div>
      {error ? (
        <InlineAlert title="Walking distances unavailable" tone="warning">
          {error}
          <Button size="xs" variant="outline" onClick={retry}>
            Retry
          </Button>
        </InlineAlert>
      ) : !stats ? (
        <ListState loading loadingLabel="Measuring the campus…" />
      ) : (
        <Measured
          stats={stats}
          target={target}
          profile={profile}
          figure={params.get('figure')}
          onFigure={(value) => set('figure', value)}
          within={params.get('within') ?? ''}
          onWithin={(value) => set('within', value)}
        />
      )}
      <div className="max-w-3xl space-y-1 text-xs leading-5 text-muted-foreground">
        <p>
          Storage and plant rooms are excluded. Most rooms without a mapped walk are in controlled sections. Percentiles
          use rooms with a route and are calculated separately for distance and time.
        </p>
        <p>{paceNote}</p>
        <p>{liftNote}</p>
        <p>{exitNote}</p>
      </div>
    </>
  )
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="min-w-0 space-y-3 rounded-lg border bg-card p-4 text-card-foreground">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  )
}

function Measured({
  stats,
  target,
  profile,
  figure,
  onFigure,
  within,
  onWithin,
}: {
  stats: CampusStats
  target: FigureTarget
  profile: StatProfile
  figure: string | null
  onFigure: (value?: string) => void
  within: string
  onWithin: (value?: string) => void
}) {
  const dark = useDark()
  const spread = useMemo(() => spreadOf(stats.field(target, profile)), [stats, target, profile])
  const classes = useMemo(() => distanceClasses(spread.p90 || 0, dark), [spread, dark])
  const bars = useMemo(() => {
    if (!spread.rooms.length) return undefined
    // Bars end on the map's own class breaks, so each has one colour.
    const width = classes.step / 3
    const count = Math.max(1, Math.ceil(spread.rooms[0].metres / width))
    return histogram(
      spread.rooms.map((r) => r.metres),
      { domain: [0, count * width], bins: count },
    )
  }, [spread, classes])
  if (!bars) return <EmptyHint>No room has a walk to {aTarget[target]}.</EmptyHint>
  const total = spread.rooms.length + spread.missed
  const needLift = spread.rooms.filter((r) => r.needsLift).length
  return (
    <>
      <StatGroup
        aria-label={`${statTargets[target]} · ${profileName[profile]}`}
        variant="tiles"
        items={[
          { label: 'Median', value: metresText(spread.median), note: figureTime(spread.medianSeconds) },
          {
            label: '90th percentile',
            wrapLabel: true,
            value: metresText(spread.p90),
            note: figureTime(spread.p90Seconds),
          },
          {
            label: 'Furthest',
            value: metresText(spread.rooms[0].metres),
            note: figureTime(spread.rooms[0].seconds),
          },
        ]}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <p className="min-w-0 flex-1 basis-64">
          <strong className="text-foreground">
            {spread.rooms.length.toLocaleString('en-CA')} of {total.toLocaleString('en-CA')} rooms
          </strong>{' '}
          have a public route to {aTarget[target]}
          {profile === 'nosteps' && ' without using stairs'}.
          {needLift > 0 && <> For {needLift.toLocaleString('en-CA')}, reaching the closest door requires a lift.</>}
        </p>
        <Button asChild size="sm" variant="outline">
          <Link to={statsMapUrl({ profile, colour: target })}>
            <MapPin /> Colour the rooms on the map
          </Link>
        </Button>
      </div>
      <CampusFigures
        stats={stats}
        target={target}
        profile={profile}
        spread={spread}
        classes={classes}
        figure={figure}
        onFigure={onFigure}
      />
      <Card title={`Rooms by walk to ${aTarget[target]}`}>
        <ValueHistogram
          histogram={bars}
          plot={GraphKitHistogramPlot}
          height={200}
          label={`Rooms by walk to ${aTarget[target]}`}
          unit="rooms"
          formatValue={(v) => Math.round(v) + ' m'}
          barColor={(bin) => classes.colour(bin.from)}
          markers={[{ value: spread.median, label: 'Median' }]}
        />
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        {(['building', 'storey'] as const).map((by) => (
          <Groups key={by} by={by} stats={stats} target={target} profile={profile} classes={classes} />
        ))}
      </div>
      <Rooms spread={spread} target={target} profile={profile} classes={classes} />
      <Longest stats={stats} profile={profile} within={within} onWithin={onWithin} />
    </>
  )
}

const scopeOf = (by: 'building' | 'storey', { id }: Pick<GroupStat, 'id'>): StatScope =>
  by === 'building' ? { building: id } : { storey: id as Storey }

/** One bar for the typical room and one for the long walks, for each building or floor. */
function Groups({
  by,
  stats,
  target,
  profile,
  classes,
}: {
  by: 'building' | 'storey'
  stats: CampusStats
  target: FigureTarget
  profile: StatProfile
  classes: DistanceClasses
}) {
  const navigate = useNavigate()
  const groups = useMemo(() => {
    const all = stats.group(target, profile, by)
    return by === 'building' ? all.sort((a, b) => b.median - a.median) : all
  }, [stats, target, profile, by])
  const none = useMemo(() => {
    const shown = new Set(groups.map((g) => g.id))
    const missing = new Set(stats.rooms.map((r) => (by === 'building' ? r.building : r.storey)))
    return [...missing]
      .filter((id) => !shown.has(id))
      .map((id) => {
        if (by === 'building') return 'Building ' + id
        const venue = venueOf(id as Storey)
        return (venue === 'main' ? '' : venueNames[venue] + ' · ') + storeyName(id as Storey)
      })
  }, [groups, stats, by])
  const title = by === 'building' ? 'By building' : 'By floor'
  const series = [
    { id: 'half', name: 'Half within', color: classes.legend[1].colour, values: groups.map((g) => g.median) },
    { id: 'most', name: '9 in 10 within', color: classes.legend[3].colour, values: groups.map((g) => g.p90) },
  ]
  return (
    <Card title={title}>
      <FigureMenu
        build={() =>
          plots.categories(
            `Walk to ${aTarget[target]}, ${title.toLowerCase()}`,
            'm',
            groups.map((g) => g.label),
            series,
            true,
          )
        }
      >
        <CartesianChart
          height={groups.length * 40 + 72}
          label={`Walk to ${aTarget[target]}, ${title.toLowerCase()}`}
          horizontal
          labels={groups.map((g) => g.label)}
          labelForRow={(i) => `${groups[i].label}: ${groups[i].reached} of ${groups[i].rooms} rooms`}
          valueGutter={150}
          formatTick={(v) => v + ' m'}
          formatValue={metresText}
          series={series.map(({ id, name, color, values }) => ({ id, kind: 'bar', label: name, color, values }))}
          onSelect={(i) =>
            navigate(
              statsMapUrl({
                profile,
                colour: target,
                // A building opens on the floor with its longest walk.
                scope: { ...scopeOf(by, groups[i]), storey: groups[i].furthest.room.storey },
              }),
            )
          }
        />
      </FigureMenu>
      <p className="text-xs text-muted-foreground">{sportNote[target]}</p>
      {none.length > 0 && <p className="text-xs text-muted-foreground">No walk to one: {none.join(', ')}.</p>}
    </Card>
  )
}

const columns = [
  textColumn<Reached>('room', 'Room', ({ room }) => roomNumber(room) ?? placeUse(room), { width: 110 }),
  numberColumn<Reached>('metres', 'Metres', (r) => r.metres, { format: (m) => m.toFixed(0), width: 125 }),
  numberColumn<Reached>('minutes', 'Minutes', (r) => r.seconds / 60, { format: (m) => m.toFixed(1), width: 125 }),
  textColumn<Reached>('use', 'Use', ({ room }) => placeUse(room)),
  textColumn<Reached>('building', 'Building', ({ room }) => room.building, { width: 125 }),
  textColumn<Reached>('floor', 'Floor', ({ room }) => storeyName(room.storey), { width: 110 }),
  textColumn<Reached>('by', 'On the way', ({ floors = 0, lifts = 0 }) => climbText({ floors, lifts }), { width: 140 }),
  textColumn<Reached>('nearest', 'Closest', ({ nearest }) => nearest && placeName(nearest)),
]

const noteColumn = textColumn<Reached>('note', 'Note', (row) => cautions(row).join('. '), { width: 260 })

/** Every room, the longest walks first. */
function Rooms({
  spread,
  target,
  profile,
  classes,
}: {
  spread: Spread
  target: FigureTarget
  profile: StatProfile
  classes: DistanceClasses
}) {
  const navigate = useNavigate()
  const own = useMapTableState({ url: false })
  const state = useMemo(() => ({ ...own, activeId: 'rooms' }), [own])
  const sources = useMemo(
    () => [
      defineTableSource<Reached>({
        id: 'rooms',
        label: `Walk to ${aTarget[target]}`,
        color: classes.legend[2].colour,
        shape: 'fill',
        rows: spread.rooms,
        columns: spread.rooms.some((row) => cautions(row).length) ? [...columns, noteColumn] : columns,
        getRowId: ({ room }) => roomId(room),
        exportFileName: `unbc-walk-to-${target === 'washroom' ? 'washroom' : 'way-out'}.csv`,
      }),
    ],
    [spread, classes, target],
  )
  const table = useMapTable({
    sources,
    state,
    fill: true,
    flyOnSelect: false,
    onSelectRow: ({ room }: Reached) =>
      navigate(statsMapUrl({ profile, nearest: target, from: { storey: room.storey, key: room.key } })),
  })
  return (
    <Card title="Furthest rooms">
      <div className="h-96 overflow-hidden rounded-md border">{table.layout.bottomPane}</div>
    </Card>
  )
}

/** The two rooms with the longest shortest walk between them. */
function Longest({
  stats,
  profile,
  within,
  onWithin,
}: {
  stats: CampusStats
  profile: StatProfile
  within: string
  onWithin: (value?: string) => void
}) {
  const options = useMemo(
    () =>
      (['building', 'storey'] as const).map((by) => ({
        label: by === 'building' ? 'One building' : 'One floor',
        // Any target will do: these are only the names.
        groups: stats.group('washroom', 'walk', by).map((g) => ({ ...scopeOf(by, g), id: g.id, label: g.label })),
      })),
    [stats],
  )
  const scope = options.flatMap((o) => o.groups).find((g) => g.id === within)
  const walk = useMemo(
    () => stats.furthest(profile, scope && { building: scope.building, storey: scope.storey }),
    [stats, profile, scope],
  )
  return (
    <Card title="Furthest indoor walk">
      <SelectField
        label="Between two rooms in"
        value={scope ? within : ''}
        onChange={(e) => onWithin(e.target.value || undefined)}
        fieldClassName="max-w-sm"
      >
        <option value="">The whole campus</option>
        {options.map(({ label, groups }) => (
          <optgroup key={label} label={label}>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </optgroup>
        ))}
      </SelectField>
      {walk ? (
        <>
          <WalkSummary walk={walk} />
          <Button asChild size="sm">
            <Link
              to={statsMapUrl({
                profile,
                longest: true,
                scope: scope && { building: scope.building, storey: scope.storey },
              })}
            >
              <MapPin /> Show on map
            </Link>
          </Button>
        </>
      ) : (
        <EmptyHint>No walk joins two rooms here.</EmptyHint>
      )}
    </Card>
  )
}
