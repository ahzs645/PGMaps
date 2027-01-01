import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { arc } from 'd3'
import { MapPin } from 'lucide-react'
import { FigureMenu } from '@/components/FigureMenu'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { EmptyHint } from '@/components/ui/result-list'
import { bars } from '@/lib/plotExport'
import { textWidth } from '@/lib/section'
import { RadarPlot } from '../../../../vendor/graph-kit/src/react/RadarPlot'
import { statsMapUrl } from '../campusStatsLink'
import { metresText } from '../campusStatsView'
import { buildings } from '../live/buildings'
import { storeyName, venueNames, venueOf, type Storey } from '../mapFloors'
import { useDark } from '../useDark'
import type { FigureProps } from './figureTypes'
import { hallDirections, sectorDegrees } from './hallDirectionsData'

const spokes = Array.from({ length: 360 / sectorDegrees }, (_, i) => {
  const bearing = i * sectorDegrees
  const label = ['N', 'E', 'S', 'W'][bearing / 90] ?? ''
  return { id: String(bearing), label }
})
const ink = { text: 'hsl(var(--muted-foreground))', grid: 'hsl(var(--border))' }
const paper = ['#0a766e', '#bb6014', '#788493']
const sector = arc()
const radians = (degrees: number) => (degrees * Math.PI) / 180
function nameOf(floor: Storey, compact = false) {
  const venue = venueOf(floor)
  const short = compact ? buildings.find((b) => b.venue === venue)?.label : undefined
  return (short ?? venueNames[venue]) + ' · ' + storeyName(floor)
}
const percent = (part: number, whole: number) => {
  const share = 100 * (part / whole)
  return share > 0 && share < 0.5 ? '<1%' : Math.round(share) + '%'
}
const pathLength = (metres: number) => (metres > 0 && metres < 0.5 ? '<1 m' : metresText(metres))

/** A length-weighted rose of floor links, mirrored because the network can be read either way. */
export default function HallDirections({ stats, target, profile }: FigureProps) {
  const floors = useMemo(() => hallDirections(stats), [stats])
  const [selected, setSelected] = useState('1')
  const [group, setGroup] = useState<number | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const colours = useDark() ? ['#5cc8ba', '#f6b85c', '#9ca8b5'] : paper
  const floor = floors.find((f) => f.storey === selected) ?? floors[0]
  if (!floor) return <EmptyHint>No walking lines are available for these floors.</EmptyHint>

  const { axes, groups, separation, storey, total } = floor
  const peak = Math.max(...axes.map((axis) => axis.metres))
  const highlight = (i: number) =>
    cursor === null ? group === null || group === axes[i].group : cursor % axes.length === i
  const reading = (i: number | null) => {
    const item = i !== null ? axes[i % axes.length] : group !== null ? groups[group] : null
    if (!item) return pathLength(total) + ' mapped · Select a wedge or row'
    const label = 'bearing' in item ? item.bearing + '° ↔ ' + (item.bearing + 180) + '°' : item.label
    return label + ' · ' + pathLength(item.metres) + ' · ' + percent(item.metres, total)
  }
  const title = 'Path directions · ' + nameOf(storey)
  return (
    <div className="grid items-center gap-4 md:grid-cols-[1.6fr_minmax(16rem,1fr)]">
      <FigureMenu
        className="group/plot grid min-w-0 grid-cols-[3fr_2fr] items-center gap-2"
        build={() => {
          const chart = bars(
            'Path length by bearing from north · ' + nameOf(storey),
            'm',
            axes.map(({ bearing }) => `${bearing}°/${bearing + 180}°`),
            [{ name: 'Plan length', values: axes.map((a) => a.metres), colors: axes.map((a) => paper[a.group]) }],
            false,
            'Same-floor paths by bearing from north, rounded to the nearest 15°. Opposite directions count once.',
          )
          // Narrower figures skip every second bearing, including both peaks of the main grid.
          chart.options.width = 1100
          return chart
        }}
      >
        <div className="min-w-0 focus-within:[&_text]:font-bold">
          <RadarPlot
            key={storey + '/' + group}
            label={title}
            axes={spokes}
            series={[]}
            fontSize={12}
            measure={textWidth}
            maxRadius={136}
            ink={ink}
            onCursor={setCursor}
            describe={reading}
          >
            {({ cx, cy, radius }) => (
              <g transform={`translate(${cx},${cy})`}>
                {spokes.map(({ id }, i) => {
                  const index = i % axes.length
                  const axis = axes[index]
                  if (!axis.metres) return null
                  const angle = i * sectorDegrees
                  // The square root makes wedge area proportional to horizontal length.
                  const path = sector({
                    startAngle: radians(angle - sectorDegrees * 0.46),
                    endAngle: radians(angle + sectorDegrees * 0.46),
                    innerRadius: 0,
                    outerRadius: radius * Math.sqrt(axis.metres / peak),
                  })
                  return (
                    <path
                      key={id}
                      d={path ?? undefined}
                      fill={colours[axis.group]}
                      opacity={highlight(index) ? 1 : 0.22}
                    />
                  )
                })}
              </g>
            )}
          </RadarPlot>
        </div>
        <svg
          viewBox={floor.viewBox}
          role="img"
          aria-label={'Paths by direction on ' + nameOf(storey) + ', north up'}
          className="h-48 w-full sm:h-72"
          fill="none"
          strokeLinecap="round"
        >
          {axes.map((axis, i) => (
            <path
              key={axis.bearing}
              d={axis.path}
              vectorEffect="non-scaling-stroke"
              stroke={colours[axis.group]}
              strokeWidth={highlight(i) && (group !== null || cursor !== null) ? 2.75 : 1.75}
              opacity={highlight(i) ? 1 : 0.14}
            />
          ))}
        </svg>
        <p
          aria-hidden
          className="col-span-2 text-center text-xs tabular-nums text-muted-foreground group-focus-within/plot:font-semibold group-focus-within/plot:text-foreground"
        >
          {reading(cursor)}
        </p>
      </FigureMenu>
      <div className="min-w-0 space-y-3">
        <SelectField
          label="Floor"
          value={storey}
          onChange={(e) => {
            setSelected(e.target.value)
            setCursor(null)
            setGroup(null)
          }}
        >
          {floors.map((f) => (
            <option key={f.storey} value={f.storey}>
              {nameOf(f.storey, true)}
            </option>
          ))}
        </SelectField>
        <p className="text-sm">
          <strong>{percent(groups[0].metres + groups[1].metres, total)}</strong> of the mapped path length follows{' '}
          {groups[0].metres && groups[1].metres
            ? 'two campus grids about ' + separation + '° apart.'
            : 'a single campus grid.'}
        </p>
        <div role="group" aria-label="Highlight paths by angle">
          {groups.map(({ label, metres }, i) => (
            <Button
              key={label}
              type="button"
              size="sm"
              className="w-full justify-start tabular-nums"
              variant={group === i ? 'secondary' : 'ghost'}
              disabled={!metres}
              aria-pressed={group === i}
              onClick={() => {
                setGroup(group === i ? null : i)
                setCursor(null)
              }}
            >
              <span className="size-3 shrink-0 rounded-sm" style={{ backgroundColor: colours[i] }} />
              {label}
              <span className="ml-auto text-muted-foreground">{pathLength(metres)}</span>
              <span className="w-10 text-right">{percent(metres, total)}</span>
            </Button>
          ))}
        </div>
        <p className="text-xs leading-5 text-muted-foreground">
          Wedge area shows plan length, including ramps and room approaches. Steps and lifts are omitted. Each segment
          appears both ways, rounded to the nearest 15° from north.
        </p>
        <Button asChild size="sm" variant="outline">
          <Link to={statsMapUrl({ profile, colour: target, scope: { storey } })}>
            <MapPin /> Open this floor on the map
          </Link>
        </Button>
      </div>
    </div>
  )
}
