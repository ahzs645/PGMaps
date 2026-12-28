import { FigureMenu } from '@/components/FigureMenu'
import { profilePlotFigure } from '@/lib/plotExport'
import { ProfilePlot } from '../../../vendor/graph-kit/src/react/ProfilePlot'
import { useMemo, useState } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import {
  slopeClass,
  slopeClasses,
  STEEPEST_WALKED,
  type SlopeClass,
  type WalkPoint,
  type WalkProfile,
} from './campusGround'
import { slopeColours } from './presentation'
import { distanceText, type XY } from './walking'

/** Heights are never stretched past this: a flat walk must look flat. */
const LEAST_SPAN = 6

const grade = (value: number) =>
  Math.abs(value) > STEEPEST_WALKED ? 'over ' + STEEPEST_WALKED + '%' : Math.round(Math.abs(value)) + '%'

function readout(point: WalkPoint) {
  const at = distanceText(point.distance)
  if (point.height === null) return at + ' · Not measured'
  const slope =
    point.grade === null
      ? ''
      : Math.abs(point.grade) < 0.5
        ? ' · Level'
        : ' · ' + grade(point.grade) + (point.grade > 0 ? ' up' : ' down')
  return at + ' · ' + point.height.toFixed(1) + ' m' + slope
}

/** The ground under a walk, coloured by how steep it is. Unmeasured stretches (under a roof, past the survey) stay empty. */
export function WalkSlope({ profile, onPoint }: { profile: WalkProfile; onPoint?: (at?: XY) => void }) {
  const [index, setIndex] = useState<number>()
  const { points, metres, climb, descent, steepest, measured } = profile
  const ground = useMemo(() => points.map((p) => ({ x: p.distance, y: p.height, grade: p.grade })), [points])
  if (!metres || !points.some((p) => p.height !== null))
    return <p className="text-xs text-muted-foreground">No ground heights along this walk.</p>
  const point = index === undefined ? undefined : points[index]
  const unmeasured = metres - measured
  return (
    <div className="space-y-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        <span className="inline-flex items-center gap-1" title="Climb">
          <TrendingUp className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Climb</span> {Math.round(climb)} m
        </span>
        <span className="inline-flex items-center gap-1" title="Descent">
          <TrendingDown className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Descent</span> {Math.round(descent)} m
        </span>
        {steepest?.grade != null && <span>Steepest {grade(steepest.grade)}</span>}
      </div>
      {steepest?.grade != null && slopeClass(steepest.grade) === 'very-steep' && (
        <p className="text-muted-foreground">Red marks a sudden drop. Expect stairs or a bank beside the path.</p>
      )}
      <FigureMenu
        label="Walk profile figure"
        build={() =>
          profilePlotFigure('Ground along the walk', 'Ground', ground, {
            unit: 'Height (m)',
            description: 'Unmeasured stretches are gaps. The walking map shows slope classes.',
          })
        }
      >
        <ProfilePlot
          label="Ground height along the walk"
          points={ground}
          height={80}
          axis={false}
          gridlines={false}
          grades="fill"
          gradeColor={(value) => slopeColours[slopeClass(value)]}
          minSpan={LEAST_SPAN}
          snap
          describe={(at) => (at ? readout(points[at.index]) : 'Use the arrow keys to read along the walk')}
          onCursor={(at) => {
            if (at?.index === index) return
            setIndex(at?.index)
            onPoint?.(at ? points[at.index].coordinate : undefined)
          }}
        />
      </FigureMenu>
      <div className="flex justify-between gap-2 tabular-nums text-muted-foreground">
        {point ? (
          <span className="text-foreground">{readout(point)}</span>
        ) : (
          <>
            <span>Start</span>
            {unmeasured > 5 && <span>{distanceText(unmeasured)} not measured</span>}
            <span>{distanceText(metres)}</span>
          </>
        )}
      </div>
    </div>
  )
}

/** How much of each slope there is, under the colours the map draws them in. */
export function SlopeKey({ metres }: { metres: Record<SlopeClass, number> }) {
  return (
    <ul className="space-y-1 text-xs" aria-label="Path slope">
      {[...slopeClasses, { id: 'unmeasured', label: 'Not measured' } as const].map(
        ({ id, label }) =>
          metres[id] >= 1 && (
            <li key={id} className="flex items-center gap-2">
              <span className="h-1.5 w-5 shrink-0 rounded-full" style={{ backgroundColor: slopeColours[id] }} />
              <span className="min-w-0 flex-1">{label}</span>
              <span className="tabular-nums text-muted-foreground">{distanceText(metres[id])}</span>
            </li>
          ),
      )}
    </ul>
  )
}
