import { useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import { EmptyHint } from '@/components/ui/result-list'
import { frameTicks, SectionPlot, type Frame, type Layer } from '@/lib/section'
import { textOn } from '../../../../vendor/graph-kit/src/report-color'
import { buildingNames } from '../campusLabels'
import { statsMapUrl } from '../campusStatsLink'
import {
  aTarget,
  metresText,
  placeName,
  placeWhere,
  profileName,
  roomNumber,
  type DistanceClasses,
} from '../campusStatsView'
import { storeyName } from '../mapFloors'
import { campusSection, elevationMatrix } from './campusSectionData'
import type { FigureProps } from './figureTypes'

type Section = ReturnType<typeof campusSection>
type Block = Section['blocks'][number]
const fill = ({ median }: Block, classes: DistanceClasses) =>
  median === undefined ? classes.missed : classes.colour(median)
const elevationText = (m: number) => m.toLocaleString('en-CA', { maximumFractionDigits: 2 }) + ' m'
const ink = { fontSize: 11, gridOpacity: 0.2, gridDash: '3 3' }
const yAxis = (frame: Frame) => ({
  grid: true,
  ticks: frameTicks(frame, 'y', 31).map((value) => ({ value, label: String(value) })),
})

function drawLevels(buildings: Section['buildings'], classes: DistanceClasses): Layer[] {
  return buildings.flatMap(([, levels], x): Layer[] => [
    {
      kind: 'area',
      color: 'hsl(var(--muted))',
      points: [x - 0.33, x + 0.33].map((at) => ({ x: at, y: levels[0].elevation, to: levels.at(-1)!.elevation })),
    },
    ...levels.map(
      (level): Layer => ({
        kind: 'line',
        color: fill(level, classes),
        size: 16,
        points: [x - 0.45, x + 0.45].map((at) => ({ x: at, y: level.elevation })),
      }),
    ),
  ])
}

export default function CampusSection({ stats, target, profile, classes }: FigureProps) {
  const name = useId()
  const [chosen, choose] = useState<string>()
  const section = useMemo(() => campusSection(stats.field(target, profile)), [stats, target, profile])
  const { blocks, buildings, split, longestMedian, omitted } = section
  const layers = useMemo(() => drawLevels(buildings, classes), [buildings, classes])
  const selected = blocks.find((block) => block.id === chosen) ?? longestMedian
  if (!selected) return <EmptyHint>No room entrances have a known elevation.</EmptyHint>
  const { furthest } = selected
  const elevations = blocks.map((block) => block.elevation)
  const label = `Median walk to ${aTarget[target]} (m)`

  // Native radios give one tab stop and let the arrows step through every floor, including the split levels.
  function controls({ x, y }: Frame) {
    const width = x(1) - x(0)
    return (
      <div role="radiogroup" aria-label={label + ' by building and elevation'}>
        {buildings.map(([, levels], column) =>
          levels.map((level, i) => {
            const { median } = level
            const value = median === undefined ? '–' : width >= 52 ? metresText(median) : Math.round(median)
            const floor = width >= 86 && (level.storey === 'B' ? 'B' : storeyName(level.storey).replace(' level', ''))
            const detail = `${placeWhere(level)} · ${elevationText(level.elevation)} · ${level.reached} of ${level.count} rooms`
            // Give each thin floor up to 36 px of touch area without covering the next floor.
            const at = y(level.elevation)
            const above = i ? Math.min(18, (at - y(levels[i - 1].elevation)) / 2) : 18
            const below = levels[i + 1] ? Math.min(18, (y(levels[i + 1].elevation) - at) / 2) : 18
            return (
              <label
                key={level.id}
                title={detail}
                className="absolute cursor-pointer"
                style={{ left: x(column - 0.5), width, top: at - above, height: above + below }}
              >
                <input
                  type="radio"
                  name={name}
                  className="peer sr-only"
                  checked={level.id === selected?.id}
                  onChange={() => choose(level.id)}
                  aria-label={`${floor ? floor + ' ' : ''}${median === undefined ? 'No route' : metresText(median)} · ${detail}`}
                />
                <span
                  aria-hidden="true"
                  className="absolute inset-x-[5%] flex h-4 -translate-y-1/2 items-center justify-evenly whitespace-nowrap text-3xs tabular-nums hover:ring-1 hover:ring-foreground peer-checked:z-10 peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:underline peer-focus-visible:decoration-2 sm:text-xs"
                  style={{ top: above, color: textOn(fill(level, classes)) }}
                >
                  {floor && <span className="text-2xs">{floor}</span>}
                  <strong>{value}</strong>
                </span>
              </label>
            )
          }),
        )}
      </div>
    )
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {split && split.span > 0 && (
          <>
            The {split.count} rooms on {storeyName(split.storey)} have entrances at {split.heights} elevations, spanning{' '}
            <strong className="text-foreground">{elevationText(split.span)}</strong>.{' '}
          </>
        )}
        Select a level for its longest walk. A dash means no mapped route.
      </p>
      <FigureMenu build={() => elevationMatrix(section, label + ' · ' + profileName[profile])}>
        <ChartAxisTitles y="Elevation (m)" right={label} x="Building">
          <SectionPlot
            label={label + ' by building and elevation'}
            className="text-muted-foreground"
            height={408}
            layers={layers}
            x={[-0.5, buildings.length - 0.5]}
            y={[Math.min(...elevations) - 1, Math.max(...elevations) + 1]}
            inset={{ top: 0, bottom: 18, left: 29, right: 0 }}
            xAxis={{ ticks: buildings.map(([building], value) => ({ value, label: building })) }}
            yAxis={yAxis}
            ink={ink}
            overlay={controls}
          />
        </ChartAxisTitles>
      </FigureMenu>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
        <div className="min-w-0 space-y-1" aria-live="polite" aria-atomic>
          <p className="text-sm font-medium">
            {selected.building} {buildingNames[selected.building]} · {storeyName(selected.storey)} ·{' '}
            {elevationText(selected.elevation)}
          </p>
          <p className="text-xs text-muted-foreground">
            {selected.reached} of {selected.count} rooms with a route
            {selected.median !== undefined && ` · Median ${metresText(selected.median)}`}
            {furthest &&
              ` · Longest ${metresText(furthest.metres)} from ${roomNumber(furthest.room) ?? placeName(furthest.room)}`}
            {furthest?.needsLift && ' · Requires a lift'}
            {selected.unconfirmed && ' · Includes a lift with an unconfirmed landing'}
          </p>
        </div>
        {furthest && (
          <Button asChild size="sm" variant="outline">
            <Link
              to={statsMapUrl({
                profile,
                nearest: target,
                from: { key: furthest.room.key, storey: furthest.room.storey },
              })}
            >
              <MapPin /> Show walk on map
            </Link>
          </Button>
        )}
      </div>
      {omitted > 0 && <p className="text-xs text-muted-foreground">{omitted} rooms have no single entrance height.</p>}
    </div>
  )
}
