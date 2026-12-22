import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { linePath } from '@/lib/chartMarks'
import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react'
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

const WIDTH = 320
const TOP = 8
const FLOOR = 76
const HEIGHT = 82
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

/**
 * The ground under a walk, coloured by how steep it is. Not `TrailProfile`: that draws an even,
 * unbroken trace, and a campus walk has stretches with no ground to read (under a roof, past the
 * survey) that must stay empty.
 */
export function WalkSlope({ profile, onPoint }: { profile: WalkProfile; onPoint?: (at?: XY) => void }) {
  const [index, setIndex] = useState<number>()
  const title = useId()
  const { points, metres, climb, descent, steepest, measured } = profile
  const drawing = useMemo(() => {
    const heights = points.flatMap((p) => (p.height === null ? [] : [p.height]))
    if (!heights.length || !metres) return
    const low = Math.min(...heights)
    const span = Math.max(LEAST_SPAN, Math.max(...heights) - low)
    const x = (d: number) => (d / metres) * WIDTH
    const y = (h: number) => FLOOR - 6 - ((h - low) / span) * (FLOOR - 6 - TOP)
    const areas = new Map<SlopeClass, string>()
    const outline: { x: number; y: number | null }[] = []
    let gaps = ''
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]]
      // Two legs of a trip meet where the walk goes indoors.
      if (b.distance <= a.distance) {
        outline.push({ x: x(a.distance), y: null })
        continue
      }
      if (a.height === null || b.height === null) {
        outline.push({ x: x(a.distance), y: null })
        gaps += `M${x(a.distance)} ${FLOOR}H${x(b.distance)}`
        continue
      }
      const slope = slopeClass(a.grade !== null && b.grade !== null ? (a.grade + b.grade) / 2 : (a.grade ?? b.grade))
      areas.set(
        slope,
        (areas.get(slope) ?? '') +
          `M${x(a.distance)} ${FLOOR}V${y(a.height)}L${x(b.distance)} ${y(b.height)}V${FLOOR}Z`,
      )
      if (outline.at(-1)?.y == null) outline.push({ x: x(a.distance), y: y(a.height) })
      outline.push({ x: x(b.distance), y: y(b.height) })
    }
    return { areas, line: linePath(outline) ?? '', gaps, x, y }
  }, [points, metres])
  if (!drawing) return <p className="text-xs text-muted-foreground">No ground heights along this walk.</p>
  const { x, y } = drawing
  const point = index === undefined ? undefined : points[index]
  function show(next?: number) {
    setIndex(next)
    onPoint?.(next === undefined ? undefined : points[next].coordinate)
  }
  function read(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    if (!box.width) return
    const at = ((e.clientX - box.left) / box.width) * metres
    let near = 0
    for (let i = 1; i < points.length; i++)
      if (Math.abs(points[i].distance - at) < Math.abs(points[near].distance - at)) near = i
    if (near !== index) show(near)
  }
  function key(e: KeyboardEvent) {
    const last = points.length - 1
    const next = { ArrowRight: (index ?? -1) + 1, ArrowLeft: (index ?? 1) - 1, Home: 0, End: last }[e.key]
    if (next === undefined) return
    e.preventDefault()
    show(Math.max(0, Math.min(last, next)))
  }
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
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        className="block h-20 w-full cursor-crosshair touch-pan-y rounded-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        role="slider"
        tabIndex={0}
        aria-label="Ground height along the walk"
        aria-describedby={title}
        aria-valuemin={0}
        aria-valuemax={Math.round(metres)}
        aria-valuenow={Math.round(point?.distance ?? 0)}
        aria-valuetext={point ? readout(point) : 'Use the arrow keys to read along the walk'}
        onPointerMove={read}
        onPointerDown={read}
        onPointerLeave={() => show()}
        onBlur={() => show()}
        onKeyDown={key}
      >
        {[...drawing.areas].map(([slope, d]) => (
          <path key={slope} d={d} fill={slopeColours[slope]} opacity={slope === 'unmeasured' ? 0.45 : 0.9} />
        ))}
        <path d={`M0 ${FLOOR}H${WIDTH}`} stroke="currentColor" opacity={0.25} vectorEffect="non-scaling-stroke" />
        <path
          d={drawing.gaps}
          stroke={slopeColours.unmeasured}
          strokeWidth={4}
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
        <path d={drawing.line} fill="none" stroke="currentColor" strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
        {point && (
          <path
            d={`M${x(point.distance)} ${point.height === null ? TOP : y(point.height)}V${FLOOR}`}
            stroke="currentColor"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        )}
      </svg>
      <AnalysisFigureButton
        label="Walk profile figure"
        build={() =>
          plots.lines(
            'Ground along the walk',
            'Distance (m)',
            'Height (m)',
            [
              {
                name: 'Ground',
                points: points.flatMap((p, i): [number, number | null][] =>
                  i && p.distance === points[i - 1].distance
                    ? [
                        [p.distance, null],
                        [p.distance, p.height],
                      ]
                    : [[p.distance, p.height]],
                ),
              },
            ],
            undefined,
            'Unmeasured stretches are gaps. The walking map shows slope classes.',
          )
        }
      />
      <div id={title} className="flex justify-between gap-2 tabular-nums text-muted-foreground">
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
