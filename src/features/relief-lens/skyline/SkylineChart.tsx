import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { cardinalDirection } from '@pgmaps/geo-toolkit/calculations/bearings'
import { formatLength } from '@pgmaps/geo-toolkit/format'
import { SKYLINE_FLAG, skylineAt, type PeakSight, type Skyline } from '@pgmaps/geo-toolkit/terrain/skyline'
import { useElementSize } from '@/hooks/useElementSize'
import { cn } from '@/lib/utils'
import {
  axisTicks,
  bearingTicks,
  DISTANCE_BANDS,
  peakAtBearing,
  placePeakLabels,
  skylineAltitudeRange,
  skylineChartScales,
  skylinePaths,
  type SkylineChartScales,
} from './chartLayout'

export interface SkylineChartProps {
  skyline: Skyline
  /** Peaks judged on this skyline; the hidden ones are not drawn. */
  peaks?: readonly PeakSight[]
  /** The bearing read, when the page holds it (a ray on the map follows it); otherwise the chart keeps its own. */
  bearing?: number | null
  onBearingChange?: (bearing: number | null) => void
  /** Drawn on the chart's own axes, clipped to the plot: the Sun, the Moon, stars. */
  overlay?: (scales: SkylineChartScales) => ReactNode
  /** Altitudes the plot must also show, degrees (the Sun's arc). */
  includeAltitudes?: readonly [min: number, max: number]
  /** More about a bearing for the readout (what the overlay has there). */
  describeBearing?: (bearing: number) => string | null
  /** The middle of the view on a narrow screen, where the chart shows part of the circle (default south). */
  initialBearing?: number
  height?: number
  /** Another skyline is on its way: draw this one faded. */
  stale?: boolean
  className?: string
}

const AXIS_LEFT = 36
const AXIS_BOTTOM = 22
/** Under this width a whole circle is unreadable: show this many degrees and pan. */
const NARROW = 640
const NARROW_SPAN = 120
/** Ground tones by distance band, near to far: one hue thinning out, over the card. */
const BAND_OPACITY = [0.62, 0.44, 0.28, 0.16]
const LABEL_FONT = 11

let context: CanvasRenderingContext2D | null | undefined
/** Width of a label; a fair guess where there is no canvas. */
function labelWidth(text: string): number {
  if (context === undefined && typeof document !== 'undefined') {
    context = document.createElement('canvas').getContext('2d')
    if (context) context.font = `500 ${LABEL_FONT}px ${getComputedStyle(document.body).fontFamily}`
  }
  return context ? context.measureText(text).width + 1 : text.length * 6.4
}

const degrees = (value: number, digits = 1) => `${value < 0 ? '−' : ''}${Math.abs(value).toFixed(digits)}°`
const bearingText = (bearing: number) =>
  `${((Math.round(bearing * 10) % 3600) / 10).toFixed(1).padStart(5, '0')}° ${cardinalDirection(bearing)}`

function doubt(reading: ReturnType<typeof skylineAt>): string | null {
  if (reading.flags & SKYLINE_FLAG.missingGround) return 'some ground this way could not be read'
  if (reading.flags & SKYLINE_FLAG.rivalRidge && reading.rivalDistanceMeters)
    return `a ridge ${formatLength(reading.rivalDistanceMeters)} away stands about as high`
  if (reading.flags & SKYLINE_FLAG.rangeEnd) return 'the range ends here, so ground beyond may stand higher'
  return null
}

/**
 * The skyline all the way round: how high the ground stands against the sky at each true bearing.
 * A wide panel shows the whole circle from north; a narrow one shows a third of it and pans with a
 * drag. Point, tap or use the arrow keys to read a bearing.
 */
export function SkylineChart({
  skyline,
  peaks = [],
  bearing: heldBearing,
  onBearingChange,
  overlay,
  includeAltitudes,
  describeBearing,
  initialBearing = 180,
  height = 220,
  stale = false,
  className,
}: SkylineChartProps) {
  const container = useRef<HTMLDivElement>(null)
  const { width } = useElementSize(container, { box: 'content', immediate: true })
  const clip = useId(),
    hatch = useId(),
    hint = useId()
  const [ownBearing, setOwnBearing] = useState<number | null>(null)
  const [middle, setMiddle] = useState(initialBearing)
  const drag = useRef<{ x: number; middle: number; moved: boolean } | null>(null)
  const cursor = heldBearing === undefined ? ownBearing : heldBearing
  const narrow = width > 0 && width < NARROW
  const spanDegrees = narrow ? NARROW_SPAN : 360

  const [includeLow, includeHigh] = includeAltitudes ?? []
  const range = useMemo(
    () =>
      skylineAltitudeRange(
        skyline,
        peaks,
        includeLow === undefined || includeHigh === undefined ? undefined : [includeLow, includeHigh],
      ),
    [skyline, peaks, includeLow, includeHigh],
  )
  const scales = useMemo(
    () =>
      skylineChartScales({
        left: AXIS_LEFT,
        right: Math.max(AXIS_LEFT + 1, width - 8),
        // Three rows of names above the highest ground.
        top: peaks.some((peak) => peak.status !== 'hidden') ? 46 : 8,
        bottom: height - AXIS_BOTTOM,
        startBearing: narrow ? middle - NARROW_SPAN / 2 : 0,
        spanDegrees,
        minAltitude: range[0],
        maxAltitude: range[1],
      }),
    [width, height, narrow, middle, spanDegrees, range, peaks],
  )
  const paths = useMemo(() => skylinePaths(skyline, scales), [skyline, scales])
  const { labels, dropped } = useMemo(
    () => placePeakLabels(peaks, skyline, scales, { measure: labelWidth, top: 2 }),
    [peaks, skyline, scales],
  )
  const bandsShown = useMemo(() => {
    const shown = new Set<number>()
    skyline.distance.forEach((meters, i) => {
      if (skyline.altitude[i] === skyline.altitude[i])
        shown.add(DISTANCE_BANDS.findIndex((band) => meters < band.upToMeters))
    })
    return shown
  }, [skyline])
  const highest = useMemo(() => {
    let best = -1
    skyline.altitude.forEach((value, i) => {
      if (value === value && (best < 0 || value > skyline.altitude[best])) best = i
    })
    return best < 0 ? null : skylineAt(skyline, (best * 360) / skyline.count)
  }, [skyline])

  const setCursor = (next: number | null) => {
    if (heldBearing === undefined) setOwnBearing(next)
    onBearingChange?.(next)
  }
  const perDegree = (scales.right - scales.left) / spanDegrees
  const pointed = (event: PointerEvent<SVGSVGElement>) =>
    Math.min(scales.right, Math.max(scales.left, event.clientX - event.currentTarget.getBoundingClientRect().left))

  function down(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return
    drag.current = { x: event.clientX, middle, moved: false }
    if (narrow) event.currentTarget.setPointerCapture(event.pointerId)
  }
  function move(event: PointerEvent<SVGSVGElement>) {
    const held = drag.current
    if (held && narrow) {
      const by = event.clientX - held.x
      if (!held.moved && Math.abs(by) < 6) return
      held.moved = true
      setMiddle((held.middle - by / perDegree + 720) % 360)
    } else if (event.pointerType === 'mouse' || held) setCursor(scales.bearingAt(pointed(event)))
  }
  function up(event: PointerEvent<SVGSVGElement>) {
    if (drag.current && !drag.current.moved) setCursor(scales.bearingAt(pointed(event)))
    drag.current = null
  }
  function key(event: KeyboardEvent<SVGSVGElement>) {
    const step = event.shiftKey ? 10 : 1
    const from = cursor ?? (narrow ? middle : initialBearing)
    let next: number | null
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') next = Math.round(from) + step
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') next = Math.round(from) - step
    else if (event.key === 'PageUp') next = from + 45
    else if (event.key === 'PageDown') next = from - 45
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = 359
    else if (event.key === 'Escape' && cursor !== null) next = null
    else return
    event.preventDefault()
    if (next === null) return setCursor(null)
    next = (next + 360) % 360
    setCursor(next)
    // Keep what is read in view.
    const x = scales.x(next)
    if (narrow && (x < scales.left + 12 || x > scales.right - 12)) setMiddle(next)
  }

  const reading = cursor === null ? null : skylineAt(skyline, cursor)
  const peak = cursor === null ? null : peakAtBearing(peaks, cursor, Math.max(0.6, 8 / perDegree))
  const known = reading && Number.isFinite(reading.altitude)
  const extra = cursor === null ? null : (describeBearing?.(cursor) ?? null)
  const facts = !reading
    ? []
    : known
      ? [
          `skyline ${degrees(reading.altitude)}`,
          `${formatLength(reading.distanceMeters)} away`,
          `ground ${Math.round(reading.elevationMeters)} m`,
        ]
      : ['no ground read this way']
  const doubted = reading && known ? doubt(reading) : null
  const named = peak
    ? `${peak.peak.name}, ${degrees(peak.altitude)}, ${formatLength(peak.distanceMeters)} away${peak.status === 'borderline' ? ', borderline' : ''}`
    : null
  const cursorX = cursor === null ? null : scales.x(cursor)
  const cursorShown = cursorX !== null && cursorX >= scales.left - 0.5 && cursorX <= scales.right + 0.5
  const uncertainAny = skyline.flags.some((flag) => flag !== 0)

  return (
    <div ref={container} className={cn('w-full min-w-0 text-foreground', className)}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          className={cn(
            'block select-none rounded-md outline-none',
            narrow ? 'cursor-grab touch-pan-y active:cursor-grabbing' : 'cursor-crosshair touch-pan-y',
            stale && 'opacity-50',
          )}
          role="slider"
          tabIndex={0}
          aria-label="Skyline by true bearing"
          aria-describedby={hint}
          aria-valuemin={0}
          aria-valuemax={360}
          aria-valuenow={Math.round(cursor ?? (narrow ? middle : initialBearing))}
          aria-valuetext={
            reading
              ? [bearingText(reading.bearing), ...facts, named, extra, doubted].filter(Boolean).join(', ')
              : 'No bearing chosen'
          }
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => (drag.current = null)}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse' && !drag.current) setCursor(null)
          }}
          onKeyDown={key}
        >
          <defs>
            <clipPath id={clip}>
              <rect
                x={scales.left}
                y={0}
                width={Math.max(0, scales.right - scales.left)}
                height={Math.max(0, scales.bottom)}
              />
            </clipPath>
            <pattern id={hatch} width={4} height={4} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width={2} height={4} className="fill-warning" />
            </pattern>
          </defs>
          {axisTicks(scales.minAltitude, scales.maxAltitude, Math.max(2, (scales.bottom - scales.top) / 34)).map(
            (tick) => (
              <g key={tick}>
                <line
                  x1={scales.left}
                  x2={scales.right}
                  y1={scales.y(tick)}
                  y2={scales.y(tick)}
                  className={tick === 0 ? 'stroke-muted-foreground' : 'stroke-border'}
                  strokeWidth={1}
                />
                <text
                  x={scales.left - 6}
                  y={scales.y(tick)}
                  dy="0.32em"
                  textAnchor="end"
                  fontSize={LABEL_FONT}
                  className="fill-muted-foreground tabular-nums"
                >
                  {degrees(tick, Number.isInteger(tick) ? 0 : 1)}
                </text>
              </g>
            ),
          )}
          <g clipPath={`url(#${clip})`}>
            {paths.ground.map((d, band) => (
              <path key={band} d={d} className="fill-muted-foreground" fillOpacity={BAND_OPACITY[band]} />
            ))}
            <path
              d={paths.certain}
              fill="none"
              className="stroke-foreground"
              strokeWidth={1.75}
              strokeLinejoin="round"
            />
            <path
              d={paths.uncertain}
              fill="none"
              className="stroke-warning"
              strokeWidth={2.25}
              strokeLinejoin="round"
              strokeDasharray="4 2"
            />
            {paths.uncertainSpans.map(([from, to]) => (
              <rect key={from} x={from} y={scales.bottom - 6} width={to - from} height={6} fill={`url(#${hatch})`} />
            ))}
            {overlay?.(scales)}
          </g>
          {labels.map(({ sight, x, y, textX, textY }) => (
            <g key={`${sight.peak.name}|${sight.bearing}`} pointerEvents="none">
              <line x1={x} x2={x} y1={y - 5} y2={textY + 3} className="stroke-muted-foreground" strokeWidth={1} />
              <circle
                cx={x}
                cy={y}
                r={3.5}
                strokeWidth={1.75}
                className={
                  sight.status === 'borderline' ? 'fill-card stroke-foreground' : 'fill-foreground stroke-card'
                }
              />
              <text
                x={textX}
                y={textY}
                fontSize={LABEL_FONT}
                fontWeight={500}
                paintOrder="stroke"
                strokeWidth={3}
                strokeLinejoin="round"
                className="fill-foreground stroke-card"
              >
                {sight.peak.name}
              </text>
            </g>
          ))}
          {bearingTicks(scales).map(({ bearing: tick, x }, i, ticks) =>
            // At the edges a label is pushed inwards; leave out one that would touch its neighbour.
            (i === 0 || i === ticks.length - 1) &&
            scales.spanDegrees < 360 &&
            (x < scales.left + 14 || x > scales.right - 14) ? null : (
              <text
                key={i}
                x={x}
                y={scales.bottom + 15}
                textAnchor={x < scales.left + 8 ? 'start' : x > scales.right - 8 ? 'end' : 'middle'}
                fontSize={LABEL_FONT}
                fontWeight={tick % 90 === 0 ? 600 : 400}
                className={cn('tabular-nums', tick % 90 === 0 ? 'fill-foreground' : 'fill-muted-foreground')}
              >
                {tick % 45 === 0 ? cardinalDirection(tick, 8) : `${tick}°`}
              </text>
            ),
          )}
          {cursorShown && reading && (
            <g pointerEvents="none">
              <line x1={cursorX} x2={cursorX} y1={0} y2={scales.bottom} className="stroke-foreground" strokeWidth={1} />
              {known && (
                <circle
                  cx={cursorX}
                  cy={scales.y(reading.altitude)}
                  r={4}
                  strokeWidth={2}
                  className="fill-foreground stroke-card"
                />
              )}
            </g>
          )}
        </svg>
      )}
      <AnalysisFigureButton
        build={() =>
          plots.lines(
            'Skyline',
            'True bearing (°)',
            'Altitude (°)',
            [
              {
                name: 'Skyline',
                points: Array.from(skyline.altitude, (value, i) => [(i * 360) / skyline.count, value] as const),
              },
            ],
            undefined,
            'Bare ground, from the chosen eye. Bearings where no ground was read leave gaps.',
          )
        }
      />
      {/* Two lines kept clear, so nothing under the chart moves as the pointer does. */}
      <div className="min-h-[2.75rem] pt-1 text-xs leading-snug" aria-hidden={reading !== null}>
        {reading ? (
          <>
            <p className="tabular-nums">
              <span className="font-semibold">{bearingText(reading.bearing)}</span>
              {facts.map((fact) => ` · ${fact}`)}
            </p>
            <p className="text-muted-foreground">
              {[named, extra].filter(Boolean).join(' · ')}
              {doubted && (
                <span className="text-warning">
                  {named || extra ? ' · ' : ''}Less certain: {doubted}
                </span>
              )}
            </p>
          </>
        ) : (
          <p className="text-muted-foreground" id={hint}>
            {highest &&
              `Highest ${degrees(highest.altitude)} at ${bearingText(highest.bearing)}, ${formatLength(highest.distanceMeters)} away. `}
            {narrow
              ? 'Drag to look round, tap to read a bearing.'
              : 'Point at the skyline, or use the arrow keys, to read a bearing.'}
            {dropped.length > 0 &&
              ` ${dropped.length} more ${dropped.length === 1 ? 'peak is' : 'peaks are'} named there.`}
          </p>
        )}
      </div>
      <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground" aria-label="Key">
        <li>Skyline ground:</li>
        {DISTANCE_BANDS.map(
          (band, i) =>
            bandsShown.has(i) && (
              <li key={band.label} className="flex items-center gap-1">
                <svg width={12} height={10} aria-hidden>
                  <rect width={12} height={10} rx={2} className="fill-muted-foreground" fillOpacity={BAND_OPACITY[i]} />
                </svg>
                {band.label}
              </li>
            ),
        )}
        {uncertainAny && (
          <li className="flex items-center gap-1">
            <svg width={16} height={10} aria-hidden>
              <line x1={0} x2={16} y1={5} y2={5} className="stroke-warning" strokeWidth={2.25} strokeDasharray="4 2" />
            </svg>
            less certain
          </li>
        )}
        {labels.some((label) => label.sight.status === 'borderline') && (
          <li className="flex items-center gap-1">
            <svg width={10} height={10} aria-hidden>
              <circle cx={5} cy={5} r={3.5} strokeWidth={1.75} className="fill-card stroke-foreground" />
            </svg>
            borderline peak
          </li>
        )}
      </ul>
    </div>
  )
}
