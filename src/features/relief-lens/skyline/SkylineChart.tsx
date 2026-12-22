import { FigureMenu } from '@/components/FigureMenu'
import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { cardinalDirection } from '@pgmaps/geo-toolkit/calculations/bearings'
import { formatLength } from '@pgmaps/geo-toolkit/format'
import { SKYLINE_FLAG, skylineAt, type PeakSight, type Skyline } from '@pgmaps/geo-toolkit/terrain/skyline'
import { useElementSize } from '@/hooks/useElementSize'
import {
  frameTicks,
  PatternZones,
  sectionFigure,
  SectionPlot,
  textWidth,
  type AxisInk,
  type AxisSpec,
  type Frame,
} from '@/lib/section'
import { cn } from '@/lib/utils'
import {
  BAND_OPACITY,
  bearingTicks,
  DISTANCE_BANDS,
  peakAtBearing,
  placePeakLabels,
  skylineAltitudeRange,
  skylineChartScales,
  skylineLayers,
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
const LABEL_FONT = 11
/** The layers cover the view and a little more, so a drag draws them again only every so often. */
const PAN_STEP = 30
const INK: AxisInk = {
  text: 'hsl(var(--muted-foreground))',
  grid: 'hsl(var(--border))',
  halo: 'hsl(var(--card))',
  fontSize: LABEL_FONT,
}
const SCAN = { step: 1, big: 10, page: 45 }
const labelWidth = (text: string) => textWidth(text, LABEL_FONT, 500)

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

const altitudeAxis = (frame: Frame): AxisSpec => ({
  grid: true,
  ticks: frameTicks(frame, 'y').map((value) => ({
    value,
    label: degrees(value, Number.isInteger(value) ? 0 : 1),
    strong: value === 0,
  })),
})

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
  const hint = useId()
  const [ownBearing, setOwnBearing] = useState<number | null>(null)
  const [middle, setMiddle] = useState(initialBearing)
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
  const from = Math.floor(scales.startBearing / PAN_STEP) * PAN_STEP,
    to = narrow ? from + spanDegrees + PAN_STEP : from + spanDegrees
  const drawing = useMemo(() => skylineLayers(skyline, from, to), [skyline, from, to])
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

  const xAxis = useMemo<AxisSpec>(() => {
    const ticks = bearingTicks(scales)
    return {
      // At the edges a label is pushed inwards; leave out one that would touch its neighbour.
      ticks: ticks
        .filter(
          ({ x }, i) =>
            (i > 0 && i < ticks.length - 1) ||
            scales.spanDegrees >= 360 ||
            (x >= scales.left + 14 && x <= scales.right - 14),
        )
        .map(({ bearing: tick, x }) => ({
          value: scales.startBearing + ((x - scales.left) * scales.spanDegrees) / (scales.right - scales.left),
          label: tick % 45 === 0 ? cardinalDirection(tick, 8) : `${tick}°`,
          anchor: x < scales.left + 8 ? 'start' : x > scales.right - 8 ? 'end' : 'middle',
          strong: tick % 90 === 0,
        })),
    }
  }, [scales])
  const inset = useMemo(
    () => ({ left: scales.left, right: width - scales.right, top: scales.top, bottom: AXIS_BOTTOM }),
    [scales, width],
  )
  const pan = useCallback((by: number) => setMiddle((at) => (((at + by) % 360) + 360) % 360), [])
  const scan = useMemo(() => ({ ...SCAN, from: narrow ? middle : initialBearing }), [narrow, middle, initialBearing])

  /** The strip along the axis where doubt is hatched. */
  const foot = useMemo(
    () => ({
      x: (at: number) => scales.left + ((at - scales.startBearing) * (scales.right - scales.left)) / scales.spanDegrees,
      top: scales.bottom - 6,
      bottom: scales.bottom,
    }),
    [scales],
  )

  const setCursor = (next: number | null) => {
    if (heldBearing === undefined) setOwnBearing(next)
    onBearingChange?.(next)
  }
  const perDegree = (scales.right - scales.left) / spanDegrees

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
  const uncertainAny = skyline.flags.some((flag) => flag !== 0)

  return (
    <FigureMenu
      ref={container}
      className={cn('w-full min-w-0 text-foreground', className)}
      build={() =>
        sectionFigure({
          title: 'Skyline',
          xLabel: 'True bearing (°)',
          unit: 'Altitude (°)',
          description: 'Bare ground, from the chosen eye. Bearings where no ground was read leave gaps.',
          layers: [
            {
              kind: 'line',
              name: 'Skyline',
              color: '#2a78d6',
              points: Array.from(skyline.altitude, (y, i) => ({ x: (i * 360) / skyline.count, y })),
            },
          ],
        })
      }
    >
      {width > 0 && (
        <SectionPlot
          label="Skyline by true bearing"
          describedBy={hint}
          className={cn(narrow && 'active:[&>svg]:!cursor-grabbing', stale && 'opacity-50')}
          width={width}
          height={height}
          layers={drawing.layers}
          x={[scales.startBearing, scales.startBearing + spanDegrees]}
          y={range}
          inset={inset}
          xAxis={xAxis}
          yAxis={altitudeAxis}
          ink={INK}
          wrap={360}
          scan={scan}
          cursor={cursor}
          onCursor={setCursor}
          onPan={narrow ? pan : undefined}
          readings={() => [{ y: known ? reading.altitude : null, color: 'hsl(var(--foreground))' }]}
          describe={() =>
            reading
              ? [bearingText(reading.bearing), ...facts, named, extra, doubted].filter(Boolean).join(', ')
              : 'No bearing chosen'
          }
          within={() => (
            <>
              <PatternZones
                frame={foot}
                spans={drawing.uncertain}
                pattern="hatch"
                color="hsl(var(--warning))"
                opacity={1}
                weight={2}
              />
              {overlay?.(scales)}
            </>
          )}
        >
          {() => (
            <>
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
            </>
          )}
        </SectionPlot>
      )}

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
    </FigureMenu>
  )
}
