import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPin } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { ChartAxisTitles } from '@/components/ui/chart-axis-titles'
import { EmptyHint } from '@/components/ui/result-list'
import { formatClock } from '@/lib/activity/format'
import { SectionPlot, sectionFigure, type Layer } from '@/lib/section'
import { figureTargets, statsMapUrl } from '../campusStatsLink'
import { statTargets } from '../campusStatsTypes'
import { aTarget, figureTime, placeName, profileName, roomNumber } from '../campusStatsView'
import { useDark } from '../useDark'
import { destinationColours } from './figureColours'
import type { FigureProps } from './figureTypes'
import { timeBudget } from './timeBudgetData'

const print = destinationColours(false)
const ink = { fontSize: 12, gridOpacity: 0.16, halo: 'hsl(var(--card))' }
const yAxis = { grid: true, ticks: [0, 25, 50, 75, 100].map((value) => ({ value, label: value + '%' })) }
const clock = (s: number) => formatClock(s * 1000)

/** Move along the two step curves to ask how many rooms meet the same time limit. */
export default function TimeBudget({ stats, profile, target }: FigureProps) {
  const [picked, setPicked] = useState(60)
  const [preview, setPreview] = useState<number | null>(null)
  const colours = destinationColours(useDark())
  const budget = useMemo(() => timeBudget(stats, profile), [stats, profile])
  const layers = useMemo<Layer[]>(
    () =>
      budget
        ? figureTargets.map((kind) => ({
            kind: 'line',
            name: statTargets[kind],
            color: colours[kind],
            print: print[kind],
            points: budget[kind].points,
            dash: kind === 'exit' ? [7, 4] : undefined,
            size: kind === target ? 3 : 2.25,
          }))
        : [],
    [budget, target, colours],
  )
  if (!budget) return <EmptyHint>No walks have a recorded time.</EmptyHint>

  const { total, end } = budget
  const seconds = Math.min(preview ?? picked, end)
  const row = budget.at(seconds)
  const example = row.example?.[target]
  const rule = { x: seconds, label: figureTime(seconds), color: 'hsl(var(--foreground))', opacity: 0.4 }
  const ticks = (step: number) =>
    Array.from({ length: Math.floor(end / step) + 1 }, (_, i) => ({
      value: i * step,
      label: clock(i * step),
    }))
  const label = 'Time to a washroom and a way out'
  return (
    <div className="space-y-3 tabular-nums">
      <div className="flex flex-col items-start justify-between gap-x-3 gap-y-2 text-sm lg:flex-row lg:items-center">
        <p className="text-balance text-muted-foreground">
          From{' '}
          <strong className="text-foreground">
            {row.both} of {total} rooms
          </strong>
          , both destinations are within{' '}
          <strong className="whitespace-nowrap text-foreground">{figureTime(seconds)}</strong>.
        </p>
        <div className="grid w-full shrink-0 grid-cols-2 gap-x-4 text-xs sm:flex sm:w-auto">
          {figureTargets.map((kind) => (
            <span key={kind} className="flex flex-col gap-x-1.5 sm:flex-row sm:items-center">
              <span className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className={`w-6 border-t-[3px] ${kind === 'exit' ? 'border-dashed' : ''}`}
                  style={{ borderColor: colours[kind] }}
                />
                {statTargets[kind]}
              </span>
              <span>
                <strong>{row[kind].count}</strong> ({row[kind].percent.toFixed(1)}%)
              </span>
            </span>
          ))}
        </div>
      </div>
      <FigureMenu
        build={() =>
          sectionFigure({
            title: 'UNBC · ' + label + ' · ' + profileName[profile],
            description: `From ${row.both} of ${total} rooms, each walk takes ${figureTime(seconds)} or less. Rooms without a mapped walk stay in the total.`,
            xLabel: 'Walking time (s)',
            unit: 'Rooms (%)',
            x: [0, end],
            y: [0, 100],
            layers,
            rules: [rule],
          })
        }
      >
        <ChartAxisTitles y="Share of all rooms" x="Walking time (min:sec)">
          <SectionPlot
            label={label}
            className="text-muted-foreground focus-within:[&_[data-graphkit=section-rule]_text]:font-bold focus-within:[&_[data-graphkit=section-rule]_line]:stroke-2"
            layers={layers}
            x={[0, end]}
            y={[0, 100]}
            height={(width) => (width < 400 ? 218 : 246)}
            inset={{ left: 42, right: 20, top: 18, bottom: 24 }}
            xAxis={({ width }) => ({ marks: true, ticks: ticks(width < 400 ? 60 : 30) })}
            yAxis={yAxis}
            ink={ink}
            scan={{ step: 1, big: 15, page: 60 }}
            cursor={seconds}
            cursorRule={false}
            rules={[rule]}
            onCursor={(next) => setPreview(next === null ? null : Math.round(next))}
            onSelect={(value) => setPicked(Math.round(value))}
            describe={() =>
              `Within ${seconds} seconds, you can reach a washroom from ${row.washroom.count} rooms, a way out from ${row.exit.count} rooms, and both from ${row.both} of ${total} rooms.`
            }
            readings={() => figureTargets.map((kind) => ({ y: row[kind].percent, color: colours[kind] }))}
            zones={[{ x: [0, seconds], color: colours[target], opacity: 0.05 }]}
          >
            {({ x, y, left, right, top, bottom }) => {
              // Both lines only rise. Above and left of the higher mark and below and right
              // of the lower one are always clear. Near an axis the key keeps both readings.
              const at = x(seconds)
              const higher = row.washroom.percent >= row.exit.percent ? 'washroom' : 'exit'
              if (Math.min(at - left, right - at) < 52) return null
              return figureTargets.map((kind) => {
                const above = kind === higher
                const yAt = y(row[kind].percent)
                if ((above ? yAt - top : bottom - yAt) < 18) return null
                return (
                  <text
                    key={kind}
                    aria-hidden
                    x={at + (above ? -7 : 7)}
                    y={yAt + (above ? -6 : 15)}
                    textAnchor={above ? 'end' : 'start'}
                    fill={colours[kind]}
                    fontWeight={600}
                    fontSize={12}
                  >
                    {row[kind].percent.toFixed(1)}%
                  </text>
                )
              })
            }}
          </SectionPlot>
        </ChartAxisTitles>
      </FigureMenu>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p>Arrow keys adjust the time. Tap or press Enter to keep it. Rooms without a route still count.</p>
        {example && (
          <Button asChild variant="outline" size="sm" className="max-w-full text-foreground">
            <Link
              to={statsMapUrl({
                profile,
                nearest: target,
                from: { storey: example.room.storey, key: example.room.key },
              })}
            >
              <MapPin />
              <span className="truncate">
                Map {roomNumber(example.room) ?? placeName(example.room)} to {aTarget[target]}
                {example.lifts ? ' · Via lift' : null}
              </span>
            </Link>
          </Button>
        )}
      </div>
      {budget.unconfirmed && (
        <p className="text-xs text-warning">Some walks rely on a lift with an unconfirmed landing.</p>
      )}
    </div>
  )
}
