import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import { EmptyHint } from '@/components/ui/result-list'
import { formatClock } from '@/lib/activity/format'
import { frameTicks, sectionFigure, SectionPlot, type Layer } from '@/lib/section'
import { statsMapUrl } from '../campusStatsLink'
import { aTarget, climbText, metresText, placeName, profileName, roomNumber } from '../campusStatsView'
import { useDark } from '../useDark'
import { routeColours } from './figureColours'
import type { FigureProps } from './figureTypes'
import { stairComparison, type SlowerTrip } from './stairComparisonData'

const profiles = ['walk', 'nosteps'] as const
const light = routeColours(false)
const clock = (seconds: number) => formatClock(Math.round(seconds) * 1000)
const xLabel = 'Rooms, largest time increase first'
const roomLabel = ({ walk }: SlowerTrip) => roomNumber(walk.room) ?? placeName(walk.room)

/** Each pair of dots is one room. A lift wait can make a shorter walk take longer. */
export default function StairComparison({ stats, target, profile }: FigureProps) {
  const colours = routeColours(useDark())
  const { paired, lost, slower } = useMemo(
    () => stairComparison(stats.field(target, 'walk'), stats.field(target, 'nosteps')),
    [stats, target],
  )
  const [picked, setPicked] = useState(1)
  const [preview, setPreview] = useState<number | null>(null)
  const plot = useMemo(() => {
    const stops = slower.map((_, i) => i + 1)
    const layers: Layer[] = [
      {
        kind: 'stems',
        name: profileName.nosteps,
        span: 'Extra time',
        color: colours.nosteps,
        print: light.nosteps,
        opacity: 0.55,
        size: 2,
        points: slower.map(({ walk, nosteps }, i) => ({ x: i + 1, y: nosteps.seconds, to: walk.seconds })),
      },
      ...profiles.map(
        (key): Layer => ({
          kind: 'dots',
          name: profileName[key],
          color: colours[key],
          print: light[key],
          size: 2.5,
          points: slower.map((row, i) => ({ x: i + 1, y: row[key].seconds })),
        }),
      ),
    ]
    const end = Math.max(30, 30 * Math.ceil(Math.max(...slower.map((r) => r.nosteps.seconds)) / 30))
    return { stops, layers, end }
  }, [slower, colours])

  const { stops, layers, end } = plot
  const tick = end > 180 ? 60 : 30
  const selected = Math.min(preview ?? picked, slower.length)
  const trip = slower[selected - 1]
  const shorter = slower.filter(({ walk, nosteps }) => nosteps.metres < walk.metres).length
  const title = 'Time to ' + aTarget[target] + ' by route setting'
  const lostNote = lost > 0 && (
    <p className="text-xs text-muted-foreground">
      {lost} more {lost === 1 ? 'room has' : 'rooms have'} a route only when stairs are allowed.
    </p>
  )
  if (!trip)
    return (
      <>
        <EmptyHint>
          {paired ? 'Avoiding stairs adds no time on the walks compared.' : 'No room has both routes.'}
        </EmptyHint>
        {lostNote}
      </>
    )
  const name = roomLabel(trip)
  const x = [0.5, slower.length + 0.5] as const
  const y = [0, end] as const
  const extra = trip.extra < 1 ? 'Under 1 s' : clock(trip.extra)
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Avoiding stairs adds time for{' '}
        <strong className="text-foreground">
          {slower.length} of {paired} rooms
        </strong>{' '}
        with both routes to {aTarget[target]}.
        {shorter > 0 && (
          <>
            {' '}
            In {shorter} {shorter === 1 ? 'case' : 'cases'} the walk gets shorter but takes longer.
          </>
        )}
      </p>
      {lostNote}
      <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
        <FigureMenu
          build={() => {
            const figure = sectionFigure({
              title,
              xLabel,
              unit: 'Seconds',
              layers,
              x,
              y,
              description: 'One pair per room where avoiding stairs takes longer. The closest destination can change.',
              rules: [{ x: selected, label: name, color: light.walk }],
            })
            // Keep every room identifiable in the CSV without crowding the axis.
            for (const series of figure.panels[0].series) {
              for (const point of series.points) point.note = roomLabel(slower[point.x - 1])
            }
            return figure
          }}
        >
          <ChartAxisTitles y="Estimated time (min:sec)" x={xLabel}>
            <SectionPlot
              label={title}
              className="text-muted-foreground focus-within:[&_[data-graphkit=section-cursor]_line]:stroke-2 focus-within:[&_[data-graphkit=section-cursor]_circle]:stroke-foreground"
              height={250}
              x={x}
              y={y}
              inset={{ left: 36, right: 14, top: 12, bottom: 22 }}
              xAxis={(frame) => ({
                ticks: frameTicks(frame, 'x', 42)
                  .filter(Number.isInteger)
                  .map((value) => ({ value, label: String(value) })),
                marks: true,
              })}
              yAxis={{
                grid: true,
                ticks: Array.from({ length: Math.floor(end / tick) + 1 }, (_, i) => {
                  const value = i * tick
                  return { value, label: clock(value) }
                }),
              }}
              ink={{ fontSize: 11, gridOpacity: 0.15, halo: 'hsl(var(--card))' }}
              layers={layers}
              stops={stops}
              cursor={selected}
              onCursor={setPreview}
              onSelect={setPicked}
              readings={() => profiles.map((key) => ({ y: trip[key].seconds, color: colours[key] }))}
              describe={() =>
                name + ', ' + profiles.map((key) => profileName[key] + ' ' + clock(trip[key].seconds)).join(', ')
              }
            />
          </ChartAxisTitles>
        </FigureMenu>
        <div className="space-y-3 tabular-nums">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <strong className="text-base">{name}</strong>
            <span className="text-sm font-medium" style={{ color: colours.nosteps }}>
              {extra} longer
            </span>
          </div>
          {profiles.map((key) => {
            const row = trip[key]
            return (
              <Link
                key={key}
                className="group block space-y-1 border-t pt-2 text-xs"
                aria-label={profileName[key] + ' · Show walk from ' + name + ' on the map'}
                to={statsMapUrl({ profile: key, nearest: target, from: row.room })}
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: colours[key] }} />
                  <span className="group-hover:underline">{profileName[key]}</span>
                  <ArrowUpRight aria-hidden className="size-3 text-link" />
                  <span className={profile === key ? 'ml-auto text-sm font-bold' : 'ml-auto text-sm'}>
                    {clock(row.seconds)}
                  </span>
                </span>
                {row.nearest && <span className="block">{placeName(row.nearest)}</span>}
                <span className="block text-muted-foreground">
                  {metresText(row.metres)} · {climbText({ floors: row.floors ?? 0, lifts: row.lifts ?? 0 })}
                </span>
                {row.unconfirmedLift && <span className="block text-warning">Lift landing unconfirmed</span>}
              </Link>
            )
          })}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Each line starts from one room. The closest destination can change. Times include lift waits. Tap or press Enter
        to keep a room, then choose a route to open the map.
      </p>
    </div>
  )
}
