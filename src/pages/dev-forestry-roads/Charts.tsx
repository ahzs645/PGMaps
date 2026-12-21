import { AnalysisFigureButton } from '@/components/AnalysisFigureButton'
import * as plots from '@/lib/plotExport'
import { useElementSize } from '@/hooks/useElementSize'
import { useSizeFold, type FoldThresholds } from '@/hooks/useSizeFold'
import { RoadSelect } from './Controls'
import { activeStationing, formatStationLabel, type RoadStationing } from './roadStationing'
import { groundAlong } from './roadSummaryMetrics'
import type { RoadSelectionRange } from './roadSelection'
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  PanelBottom,
  Rows3,
  TableProperties,
  type LucideIcon,
} from 'lucide-react'
import { ChartViewport, SizedChart } from '@pgmaps/geo-toolkit/visualizations/react'
import { Button } from '@/components/ui/button'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { InfoTip } from '@/components/ui/info-tip'
import { ReadoutGrid, type ReadoutItem } from '@/components/ui/readout-grid'
import { axisTicks } from './chartScale'
import { averageSlopePercent } from './chartSlope'
import { EngineeringBands, profileGradeSpans, type SightBandInput } from './EngineeringBands'
import {
  curveLabelBoxes,
  ProfileCurvePoints,
  ProfileGradeTrouble,
  PviDragReadoutBox,
  GRADE_TROUBLE_COLOR,
  SHORT_PITCH_COLOR,
} from './ProfileOverlays'
import {
  curvePoints,
  planProfileMarks,
  isGradeTrouble,
  pviDragReadout,
  signedValue,
  tangentGrades,
  type ProfileGradeLimits,
} from './profileAnnotations'
import { ProfileValueBands, useStoredFlag } from './ProfileValueBands'
import { SightDistanceBand } from './SightDistanceBand'
import { verticalCurveSummary } from './engine'
import { sideValue, templateAt } from './templates'
import { FULL_BENCH_SIDESLOPE_PERCENT } from './sectionFixes'
import {
  SIDE_SLOPE_REACH_M,
  sectionSideSlopes,
  sideSlopeChecks,
  sideSlopeLabelPlacement,
  type SideSlopeCheck,
} from './sectionSideSlope'
import { constrainPviDrag, MIN_PVI_GAP_M } from './verticalTools'
import { pviBaseline } from './gradeEdit'
import {
  JUNCTION_LABEL_FONT_PX,
  junctionLabelText,
  junctionMarkerY,
  useProfileEditing,
  type JunctionLabelPlacement,
} from './ProfileEditing'
import {
  CROSSING_CLUSTER_PX,
  clearFirst,
  clusterByPixels,
  fittingText,
  gradeLabelSpots,
  junctionDifferenceShown,
  junctionLabelNames,
  lineBoxes,
  lineLevelAt,
  placeLabels,
  rotatedTextBox,
  textBox,
  textWidthPx,
  type LabelBox,
  type LabelCandidate,
} from './profileLabelLayout'
import {
  DITCH_END_MARK_MIN_PX,
  DITCH_LABEL_MIN_PX,
  ditchEndLabels,
  ditchGradeLabel,
  ditchStretches,
  ditchTips,
} from './profileDitches'
import { JUNCTION_SNAP_M } from './junctionTurn'
import type { ProfileJunction } from './profileJunctions'
import { classifySectionOffset, sectionCodePoints, sectionSampleAt } from './sectionGeometry'
import { courseStack, type StationStructure } from './sectionStructures'
import { massHaulDiagram, ordinateAt, type HaulClassBand } from './massHaul'
import { haulDiagram, haulDirectionRuns, haulShading, type HaulDiagramRowKey } from './haulDiagram'
import type { HaulMovement } from './engineeringTypes'
import {
  gradeDiagram,
  groundGradeIntervals,
  rollingGrade,
  steepestAverage,
  GROUND_GRADE_CHORD_M,
  type GradeAverageSettings,
  type RollingGradePoint,
} from './gradeDiagram'
import { GradeAverageOptions } from './GradeAverageOptions'
import type { GradeRule } from './designStandards'
import {
  heldSectionDomain,
  holdSectionFrame,
  pinnedSectionOutline,
  pinnedShiftText,
  roadSectionFrame,
  sectionExceedsFrame,
  type HeldSectionFrame,
} from './sectionFrame'
import { BalanceLineOverlay, BalanceWhatIfPanel, useBalanceWhatIf } from './MassHaulBalanceLine'
import { MassHaulTables } from './MassHaulTables'
import { ProfileGroundLayers } from './ProfileGroundLayers'
import type { GroundJoin, GroundStretch } from './groundLayers'
import { ProfileSearchBandLayer, SEARCH_BAND_COLOR } from './ProfileSearchBandLayer'
import type { SearchBandSample } from './profileSearchBand'
import {
  CHART_MEASURE_HINT,
  ChartMeasurementBand,
  ChartMeasurementReadout,
  useChartMeasurement,
  type MeasurementSlope,
} from './ChartMeasurement'
import type { CableLayoutOverlay } from './cableLayout/overlay'
import type { CableChartEdit } from './cableLayout/useLayoutEdit'
import { CableLayoutChartLayer } from './CableLayoutChartLayer'
import type {
  Alignment,
  AlignmentEngineering,
  CableAnalysis,
  Coordinate,
  RoadAnalysis,
  RoadStation,
  RoadTemplate,
  SectionLayer,
  VerticalControl,
  VerticalPoint,
} from './types'
import { batterSource } from './groundBatters'
import { culvertProfileMark, fixed as fixedText } from './culvertLongSection'
import { culvertBarrels, culvertShapeOf, culvertSizeText } from './culverts/culvertShape'

export const ROAD_CHART_COLORS = {
  ground: '#a07845',
  design: '#0d9488',
  cut: '#d97706',
  fill: '#3b82f6',
  selected: '#e11d48',
  mass: '#7c3aed',
  ditch: '#0369a1',
}

/** The section's top-of-rock and blasting-level lines. */
const ROCK_COLOR = '#57534e'
const BLAST_COLOR = '#be123c'
/** The fitted side-slope lines: the foreground colour, so they read in both themes beside the ground. */
const SIDE_SLOPE_COLOR = 'hsl(var(--foreground))'
const SIDE_SLOPE_WARNING_COLOR = 'hsl(var(--warning))'
/** The side-slope labels' font size, px. */
const SIDE_SLOPE_LABEL_SIZE = 9.5
const SIDE_SLOPE_CHECK_TEXT: Record<SideSlopeCheck, string> = {
  'fill-never-catches':
    'falls away at least as steeply as the template fill batter, so a fill on this side never catches',
  'cut-never-catches': 'rises at least as steeply as the template cut batter, so a cut on this side never catches',
  'full-bench-screen': `falls away at ${FULL_BENCH_SIDESLOPE_PERCENT}% or more, where full bench and end haul lead (a screen, not a BC rule)`,
}
/** A signed percentage with a true minus sign: −12%, +14%. */
const signedPercent = (value: number) => {
  const rounded = Math.round(value)
  return `${rounded < 0 ? '−' : rounded > 0 ? '+' : ''}${Math.abs(rounded)}%`
}
type Domain = [number, number, number, number]
type Point = { x: number; ground: number | null; design: number | null }
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
const finite = (n: number | null | undefined): n is number => n != null && Number.isFinite(n)
const format = (n: number | null | undefined, digits = 1) =>
  finite(n) ? n.toLocaleString('en-CA', { maximumFractionDigits: digits }) : '—'
/** Readouts keep a fixed number of decimals so columns of values line up. */
const fixed = (n: number | null | undefined, digits = 1) =>
  finite(n) ? n.toLocaleString('en-CA', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '—'

/**
 * The label of the station at a chainage: by the start station and equations of the road being
 * exported (`withStationing`) or on screen (`roadStationing.ts`), else the chainage itself,
 * `0+123.4`. `stationing` names a road's own.
 */
export function formatRoadStation(value: number, stationing?: RoadStationing | null) {
  // Also handed to `map` and callbacks: only an object is a stationing.
  return formatStationLabel(
    value,
    stationing && typeof stationing === 'object' ? stationing : stationing === null ? null : activeStationing(),
  )
}

function SelectionBand({ range, frame }: { range?: RoadSelectionRange; frame: ReturnType<typeof chartFrame> }) {
  if (!range) return null
  const left = Math.max(frame.left, frame.x(range.start)),
    right = Math.min(frame.left + frame.plotWidth, frame.x(range.end))
  if (right < left) return null
  return (
    <g data-testid="road-chart-selection" aria-label={`Selected ${range.label}`} pointerEvents="none">
      <rect
        x={left}
        y={frame.top}
        width={Math.max(3, right - left)}
        height={frame.plotHeight}
        fill="#e11d48"
        fillOpacity={0.12}
        stroke="#e11d48"
        strokeWidth={1}
      />
      <title>{range.label}</title>
    </g>
  )
}

/** Closest two drawn PVI handles come on the profile; crowded handles between them are left out until zoomed. */
export const PVI_HANDLE_MIN_GAP_PX = 28

function extent(values: Array<number | null>, minimumSpan = 4): [number, number] {
  const usable = values.filter(finite)
  if (!usable.length) return [0, minimumSpan]
  const low = Math.min(...usable),
    high = Math.max(...usable)
  const span = Math.max(minimumSpan, high - low)
  return [(low + high) / 2 - span * 0.6, (low + high) / 2 + span * 0.6]
}

/** `bottom` is the band under the plot for the station axis; a chart sharing another's axis passes less. */
function chartFrame(width: number, height: number, domain: Domain, top = 24, bottom = 36) {
  const left = width < 380 ? 48 : 58,
    right = 16
  const plotWidth = Math.max(1, width - left - right),
    plotHeight = Math.max(1, height - top - bottom)
  const x = (value: number) => left + ((value - domain[0]) / Math.max(0.001, domain[1] - domain[0])) * plotWidth
  const y = (value: number) => top + ((domain[3] - value) / Math.max(0.001, domain[3] - domain[2])) * plotHeight
  return { left, right, top, bottom, plotWidth, plotHeight, x, y }
}

function eventValue(
  event: { clientX: number; clientY: number },
  svg: SVGSVGElement,
  domain: Domain,
  top = 24,
  bottom = 36,
) {
  const bounds = svg.getBoundingClientRect()
  const frame = chartFrame(bounds.width, bounds.height, domain, top, bottom)
  return [
    domain[0] + clamp((event.clientX - bounds.left - frame.left) / frame.plotWidth, 0, 1) * (domain[1] - domain[0]),
    domain[3] - clamp((event.clientY - bounds.top - frame.top) / frame.plotHeight, 0, 1) * (domain[3] - domain[2]),
  ] as const
}

/** Chart units per screen pixel along each axis. */
function metresPerPixel(svg: SVGSVGElement, domain: Domain, top = 24, bottom = 36) {
  const bounds = svg.getBoundingClientRect()
  const frame = chartFrame(bounds.width, bounds.height, domain, top, bottom)
  return {
    chainageM: (domain[1] - domain[0]) / frame.plotWidth,
    elevationM: (domain[3] - domain[2]) / frame.plotHeight,
  }
}

function linePath(points: Point[], key: 'ground' | 'design', x: (n: number) => number, y: (n: number) => number) {
  let connected = false
  return points
    .map((p) => {
      const value = p[key]
      if (!finite(value)) {
        connected = false
        return ''
      }
      const command = `${connected ? 'L' : 'M'}${x(p.x).toFixed(2)},${y(value).toFixed(2)}`
      connected = true
      return command
    })
    .join(' ')
}

/** The points from `start` to `end`, ends included; `points` run along the road. */
function pointsWithin(points: Point[], start: number, end: number) {
  const first = (value: number) => {
    let low = 0,
      high = points.length
    while (low < high) {
      const mid = (low + high) >> 1
      if (points[mid].x < value) low = mid + 1
      else high = mid
    }
    return low
  }
  return points.slice(first(start - 1e-4), first(end + 1e-4))
}

/** Hatches road lengths with something missing, at least two pixels wide so a short one still shows. */
function HatchedSpans({
  spans,
  x,
  top,
  height,
  title,
}: {
  spans: Array<[number, number]>
  x: (value: number) => number
  top: number
  height: number
  title: (start: number, end: number) => string
}) {
  const id = `terrain-gap-${useId().replace(/:/g, '')}`
  if (!spans.length) return null
  return (
    <g pointerEvents="none">
      <defs>
        <pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse">
          <path d="M-1,1 L1,-1 M0,6 L6,0 M5,7 L7,5" stroke="#b45309" strokeWidth={1} opacity={0.4} />
        </pattern>
      </defs>
      {spans.map(([start, end]) => (
        <rect
          key={start}
          data-terrain-gap
          x={x(start)}
          y={top}
          width={Math.max(2, x(end) - x(start))}
          height={height}
          fill={`url(#${id})`}
        >
          <title>{title(start, end)}</title>
        </rect>
      ))}
    </g>
  )
}

/** Make absent terrain visible even when a short gap is smaller than a line stroke. */
function TerrainGapBands({
  points,
  x,
  top,
  height,
}: {
  points: Point[]
  x: (value: number) => number
  top: number
  height: number
}) {
  const spans: Array<[number, number]> = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    if (finite(a.ground) && finite(b.ground)) continue
    const previous = spans[spans.length - 1]
    if (previous?.[1] === a.x) previous[1] = b.x
    else spans.push([a.x, b.x])
  }
  return (
    <HatchedSpans
      spans={spans}
      x={x}
      top={top}
      height={height}
      title={(start, end) => `Missing terrain between ${format(start, 2)} and ${format(end, 2)} m`}
    />
  )
}

/**
 * Shades the road lengths whose ground the regional DEM gives (`groundStretches`): coarse ground read
 * where the terrain has none, or ahead of it when the person listed it first. Shaded, never hatched,
 * because the ground there is known, only coarser.
 */
function RegionalGroundBands({
  stretches,
  joins = [],
  cellM,
  x,
  top,
  height,
}: {
  stretches: readonly GroundStretch[]
  /** Where the ground passes between the terrain and the regional DEM, with the step there (`groundJoins`). */
  joins?: readonly GroundJoin[]
  cellM?: number
  x: (value: number) => number
  top: number
  height: number
}) {
  const id = `regional-ground-${useId().replace(/:/g, '')}`
  const spans = stretches.filter((stretch) => stretch.layer === 'regional')
  if (!spans.length) return null
  const size = cellM && Number.isFinite(cellM) ? ` (about ${Math.round(cellM)} m cells)` : ''
  return (
    <g pointerEvents="none" data-testid="road-profile-regional-ground">
      <defs>
        <pattern id={id} width={5} height={5} patternUnits="userSpaceOnUse">
          <circle cx={2.5} cy={2.5} r={0.7} fill="#2563eb" opacity={0.35} />
        </pattern>
      </defs>
      {spans.map(({ start, end }) => (
        <rect
          key={start}
          data-regional-ground
          x={x(start)}
          y={top}
          width={Math.max(2, x(end) - x(start))}
          height={height}
          fill={`url(#${id})`}
        >
          <title>{`Ground from the regional DEM${size} between ${format(start, 2)} and ${format(end, 2)} m`}</title>
        </rect>
      ))}
      {joins.map(({ chainage, stepM }) => {
        const step = `${stepM > 0 ? '+' : stepM < 0 ? '−' : ''}${Math.abs(stepM).toFixed(1)} m`
        return (
          <g key={`join-${chainage}`} data-ground-join={stepM.toFixed(2)}>
            <line
              x1={x(chainage)}
              x2={x(chainage)}
              y1={top}
              y2={top + height}
              stroke="#2563eb"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.7}
            />
            <text x={x(chainage) + 3} y={top + 10} fontSize={9} fill="#2563eb">
              {step}
            </text>
            <title>{`At ${format(chainage, 2)} m the ground passes between the terrain and the regional DEM: the regional DEM is ${Math.abs(stepM).toFixed(1)} m ${stepM < 0 ? 'lower' : 'higher'} there. Neither is moved to meet the other.`}</title>
          </g>
        )
      })}
    </g>
  )
}

/** Split sign changes at the true interpolated ground/design intersection. */
function differencePolygons(points: Point[], x: (n: number) => number, y: (n: number) => number) {
  const result: { points: string; color: string }[] = []
  const add = (a: Point, b: Point) => {
    if (!finite(a.ground) || !finite(a.design) || !finite(b.ground) || !finite(b.design)) return
    const difference = a.ground - a.design + (b.ground - b.design)
    if (Math.abs(difference) < 1e-8) return
    result.push({
      points: `${x(a.x)},${y(a.ground)} ${x(b.x)},${y(b.ground)} ${x(b.x)},${y(b.design)} ${x(a.x)},${y(a.design)}`,
      color: difference > 0 ? ROAD_CHART_COLORS.cut : ROAD_CHART_COLORS.fill,
    })
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i]
    if (!finite(a.ground) || !finite(a.design) || !finite(b.ground) || !finite(b.design)) continue
    const da = a.ground - a.design,
      db = b.ground - b.design
    if (da * db < 0) {
      const f = da / (da - db)
      const middle = {
        x: a.x + (b.x - a.x) * f,
        ground: a.ground + (b.ground - a.ground) * f,
        design: a.design + (b.design - a.design) * f,
      }
      add(a, middle)
      add(middle, b)
    } else add(a, b)
  }
  return result
}

/**
 * Engineering axes: a plot frame, dotted major grid on round values, minor ticks, and axis titles
 * on the outside (elevation rotated on the left, the horizontal quantity at the bottom right).
 */
function Grid({
  width,
  height,
  domain,
  xLabel,
  yLabel,
  stationTicks = false,
  top = 24,
  frameBottom = 36,
  hideXAxis = false,
  yFloor,
}: {
  width: number
  height: number
  domain: Domain
  xLabel: string
  yLabel: string
  stationTicks?: boolean
  top?: number
  frameBottom?: number
  /** Gridlines only: the station labels and title are drawn by a chart under this one that shares the axis. */
  hideXAxis?: boolean
  /** No y tick below this value: the plot below it holds something other than the axis's quantity. */
  yFloor?: number
}) {
  const f = chartFrame(width, height, domain, top, frameBottom)
  const bottom = height - f.bottom
  const xTicks = axisTicks(domain[0], domain[1], Math.max(2, Math.floor(f.plotWidth / (stationTicks ? 72 : 44))))
  const yTicks = axisTicks(domain[2], domain[3], Math.max(2, Math.floor(f.plotHeight / 26)))
  const inside = (value: number, low: number, high: number) => value >= low - 1e-9 && value <= high + 1e-9
  const xLabelText = (value: number) =>
    stationTicks
      ? formatRoadStation(value).replace(/\.0$/, '')
      : value.toLocaleString('en-CA', {
          minimumFractionDigits: xTicks.decimals,
          maximumFractionDigits: xTicks.decimals,
        })
  const tick = 'hsl(var(--muted-foreground))'
  return (
    <g fontSize="9.5" fill="hsl(var(--muted-foreground))" pointerEvents="none" data-axis-step={xTicks.step}>
      {xTicks.major
        .filter((v) => inside(v, domain[0], domain[1]))
        .map((value) => (
          <g key={`x${value}`}>
            <line
              x1={f.x(value)}
              x2={f.x(value)}
              y1={f.top}
              y2={bottom}
              stroke="hsl(var(--border))"
              strokeDasharray="1 3"
            />
            {!hideXAxis && (
              <>
                <line x1={f.x(value)} x2={f.x(value)} y1={bottom} y2={bottom + 5} stroke={tick} />
                <text x={f.x(value)} y={bottom + 15} textAnchor="middle">
                  {xLabelText(value)}
                </text>
              </>
            )}
          </g>
        ))}
      {!hideXAxis &&
        xTicks.minor
          .filter((v) => inside(v, domain[0], domain[1]))
          .map((value) => (
            <line
              key={`xm${value}`}
              x1={f.x(value)}
              x2={f.x(value)}
              y1={bottom}
              y2={bottom + 2.5}
              stroke={tick}
              opacity={0.7}
            />
          ))}
      {yTicks.major
        .filter((v) => inside(v, yFloor ?? domain[2], domain[3]))
        .map((value) => (
          <g key={`y${value}`}>
            <line
              x1={f.left}
              x2={width - f.right}
              y1={f.y(value)}
              y2={f.y(value)}
              stroke="hsl(var(--border))"
              strokeDasharray="1 3"
            />
            <line x1={f.left - 5} x2={f.left} y1={f.y(value)} y2={f.y(value)} stroke={tick} />
            <text x={f.left - 7} y={f.y(value) + 3} textAnchor="end">
              {value.toLocaleString('en-CA', {
                minimumFractionDigits: yTicks.decimals,
                maximumFractionDigits: yTicks.decimals,
                useGrouping: false,
              })}
            </text>
          </g>
        ))}
      {yTicks.minor
        .filter((v) => inside(v, yFloor ?? domain[2], domain[3]))
        .map((value) => (
          <line
            key={`ym${value}`}
            x1={f.left - 2.5}
            x2={f.left}
            y1={f.y(value)}
            y2={f.y(value)}
            stroke={tick}
            opacity={0.7}
          />
        ))}
      <rect
        x={f.left}
        y={f.top}
        width={f.plotWidth}
        height={f.plotHeight}
        fill="none"
        stroke={tick}
        strokeOpacity={0.45}
      />
      <text
        x={9}
        y={f.top + f.plotHeight / 2}
        textAnchor="middle"
        transform={`rotate(-90 9 ${f.top + f.plotHeight / 2})`}
      >
        {yLabel}
      </text>
      {/* Centred under the plot, as the elevation title is centred beside it. */}
      {!hideXAxis && (
        <text x={f.left + f.plotWidth / 2} y={height - 3} textAnchor="middle">
          {xLabel}
        </text>
      )}
    </g>
  )
}

/**
 * A chart's key. Each swatch looks like what it names: a `line` (the default), a `dashed` line, or an
 * `area` for a shaded region, drawn at the chart's own fill opacity with its edge. A `title` heads a
 * group of items, `detail` is quieter text after the label (a range or a volume), and `note` explains
 * the item on hover.
 */
type LegendItem = { label: string; color: string; swatch?: 'line' | 'dashed' | 'area'; detail?: string; note?: string }
function Legend({ items, title, testId }: { items: LegendItem[]; title?: string; testId?: string }) {
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-2xs text-muted-foreground"
      role={title ? 'group' : undefined}
      aria-label={title}
      data-testid={testId}
    >
      {title && <span className="font-medium text-foreground">{title}</span>}
      {items.map((item) => (
        <span className="inline-flex items-center gap-1.5" key={item.label} title={item.note}>
          {item.swatch === 'area' ? (
            <span
              aria-hidden
              className="size-2.5 shrink-0 border"
              style={{ borderColor: item.color, backgroundColor: `color-mix(in srgb, ${item.color} 40%, transparent)` }}
            />
          ) : (
            <span
              aria-hidden
              className="w-4 shrink-0 border-t-2"
              style={{ borderColor: item.color, borderStyle: item.swatch === 'dashed' ? 'dashed' : 'solid' }}
            />
          )}
          <span>
            {item.label}
            {item.detail && <span className="ml-1 tabular-nums opacity-80">{item.detail}</span>}
          </span>
        </span>
      ))}
    </div>
  )
}

/**
 * The chart alone, or with its legend and readouts under it. There is no readouts-only view: a
 * legend and a station readout mean nothing without the lines they describe.
 */
export type ChartView = 'chart' | 'both'
// 'details' was a readouts-only view; a browser that saved it gets the details back under the chart.
const readStoredView = (saved: string | null): ChartView | null =>
  saved === 'chart' ? 'chart' : saved === 'both' || saved === 'details' ? 'both' : null
type ChartHeaderValue = {
  /** Where the chart's own controls (zoom, scale) go, ahead of the panel toggles. */
  controls: HTMLElement | null
  target: HTMLElement | null
  view: ChartView | null
  setView: (view: ChartView) => void
}
const ChartHeaderContext = createContext<ChartHeaderValue | null>(null)

/**
 * Gives the charts inside a panel a place in its header for their view switch, and keeps the
 * chosen view for the panel, so it holds when the panel shows a different chart. Render `slot`
 * among the panel's header actions. `storageKey` remembers the choice in this browser.
 */
/** What a page may ask of a chart header from outside it (a lesson putting a readout on screen). */
export interface ChartHeaderHandle {
  /** Show the legend and readouts below the chart, as its "Details below chart" toggle does. */
  showDetails: () => void
}

export function ChartHeader({
  storageKey,
  handleRef,
  children,
}: {
  storageKey?: string
  /** Filled with the header's `ChartHeaderHandle` while it is mounted. */
  handleRef?: MutableRefObject<ChartHeaderHandle | null>
  children: (slot: ReactNode) => ReactNode
}) {
  const [controls, setControls] = useState<HTMLElement | null>(null)
  const [target, setTarget] = useState<HTMLElement | null>(null)
  const [view, setStoredView] = useState<ChartView | null>(() => {
    try {
      return readStoredView(storageKey ? localStorage.getItem(storageKey) : null)
    } catch {
      return null
    }
  })
  const setView = (next: ChartView) => {
    setStoredView(next)
    try {
      if (storageKey) localStorage.setItem(storageKey, next)
    } catch {
      // Private windows can refuse storage; the choice still holds for this session.
    }
  }
  const setViewRef = useRef(setView)
  useLayoutEffect(() => {
    setViewRef.current = setView
  })
  useEffect(() => {
    if (!handleRef) return
    handleRef.current = { showDetails: () => setViewRef.current('both') }
    return () => {
      handleRef.current = null
    }
  }, [handleRef])
  return (
    <ChartHeaderContext.Provider value={{ controls, target, view, setView }}>
      {children(
        <span className="contents">
          <span ref={setControls} className="contents" />
          <span ref={setTarget} className="contents" />
        </span>,
      )}
    </ChartHeaderContext.Provider>
  )
}

/**
 * The panel header's slot for a view's own controls, or null outside a `ChartHeader`. A table or
 * editor in a detail panel portals its toolbar there instead of taking a row above its content.
 */
export function useChartHeaderControls() {
  return useContext(ChartHeaderContext)?.controls ?? null
}

/**
 * A chart slot shorter than 260 px folds its readouts away until someone picks a view, and unfolds
 * from 284 px: more than the grip reserve folding gives back.
 */
const CHART_FOLD: FoldThresholds = { foldBelow: 260, unfoldFrom: 284 }
/**
 * Below this slot width the chart's on/off toggles (its `settings`, bands, value bands, details) share
 * one "View options" button, so a narrow panel's header keeps the view picker and the panel's own
 * buttons on screen. The header sits outside the slot, so folding it cannot change the width measured here.
 */
export const CHART_TOGGLES_FOLD_BELOW_PX = 600
/** Below this slot width the vertical exaggeration reads "×25" rather than "V ×25 auto"; its tooltip keeps the rest. */
export const PROFILE_SHORT_SCALE_BELOW_PX = 480
/** Below this slot width the profile drops its + and − buttons: the wheel and a pinch still zoom it. */
export const PROFILE_ZOOM_BUTTONS_FROM_PX = 420

/** An on/off setting a folded chart header lists as a row. */
export type ChartToggleRow = {
  /** Accessible name, the same as the header button's. */
  label: string
  text: string
  icon: LucideIcon
  on: boolean
  flip: () => void
}

function ChartSlot({
  children,
  footer,
  notice,
  settings,
  bands,
  valueBands,
  measurement,
}: {
  /**
   * May return absolutely positioned controls beside the svg; they float over the chart. `folded` is
   * true while `settings` are listed under the folded header button, so the chart leaves out their own.
   */
  children: (width: number, height: number, folded: boolean) => ReactNode
  footer?: ReactNode
  /**
   * Status outside the plot, still visible when the legend and readouts are folded: first among the
   * panel header's chart controls, or in the toggle row above the plot outside a `ChartHeader`.
   */
  notice?: ReactNode
  /**
   * The chart's own on/off settings, which its toolbar shows as buttons. When the slot folds they lead
   * the folded list instead (see `children`'s `folded`).
   */
  settings?: ChartToggleRow[]
  /** Data bands that line up under the plot, folded until the header toggle opens them. */
  bands?: { label: string; content: ReactNode }
  /** A second set of bands under the plot with its own header toggle, remembered in this browser. */
  valueBands?: { label: string; storageKey: string; content: ReactNode }
  measurement?: {
    reading: ReturnType<typeof useChartMeasurement>
    formatEndpoint: (value: number) => string
    slopes?: (start: number, end: number) => MeasurementSlope[]
  }
}) {
  const ref = useRef<HTMLDivElement>(null)
  // Folding the readouts away gives the slot back the panel's grip reserve (`data-axis-at-bottom`,
  // panel-corner.css: up to 19 px), so the fold needs a gap wider than that (`useSizeFold`).
  const size = useElementSize(ref)
  const compact = useSizeFold(size.height, CHART_FOLD)
  const header = useContext(ChartHeaderContext)
  const [localView, setLocalView] = useState<ChartView | null>(null)
  const [bandsOpen, setBandsOpen] = useState(false)
  const [valueBandsOpen, setValueBandsOpen] = useStoredFlag(valueBands?.storageKey ?? 'pgmaps-chart-value-bands')
  // Until someone picks, a short chart folds its readouts away and a tall one shows both.
  const chosen = header ? header.view : localView
  const view: ChartView = !footer ? 'chart' : (chosen ?? (compact ? 'chart' : 'both'))
  const showDetails = view === 'both'
  const bandsShown = (!!bands && bandsOpen) || (!!valueBands && valueBandsOpen)
  const toggle = (pressed: boolean) =>
    `size-8 ${pressed ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`
  const bandsToggle = bands && (
    <Button
      size="icon"
      variant="ghost"
      className={toggle(bandsOpen)}
      aria-label={bands.label}
      aria-pressed={bandsOpen}
      title={`${bandsOpen ? 'Hide' : 'Show'} ${bands.label.toLowerCase()}`}
      onClick={() => setBandsOpen(!bandsOpen)}
    >
      <Rows3 className="size-3.5" />
    </Button>
  )
  const valueBandsToggle = valueBands && (
    <Button
      size="icon"
      variant="ghost"
      className={toggle(valueBandsOpen)}
      aria-label={valueBands.label}
      aria-pressed={valueBandsOpen}
      title={`${valueBandsOpen ? 'Hide' : 'Show'} ${valueBands.label.toLowerCase()}`}
      onClick={() => setValueBandsOpen(!valueBandsOpen)}
    >
      <TableProperties className="size-3.5" />
    </Button>
  )
  const detailsToggle = footer && (
    <Button
      size="icon"
      variant="ghost"
      className={toggle(showDetails)}
      aria-label="Details below chart"
      aria-pressed={showDetails}
      title={showDetails ? 'Hide legend & readouts' : 'Show legend & readouts below the chart'}
      onClick={() => (header ? header.setView : setLocalView)(showDetails ? 'chart' : 'both')}
    >
      <PanelBottom className="size-3.5" />
    </Button>
  )
  // A narrow slot lists its toggles in one panel. An unmeasured slot (0) keeps the buttons.
  const rows: ChartToggleRow[] = [
    ...(settings ?? []),
    bands && {
      label: bands.label,
      text: bands.label,
      icon: Rows3,
      on: bandsOpen,
      flip: () => setBandsOpen(!bandsOpen),
    },
    valueBands && {
      label: valueBands.label,
      text: valueBands.label,
      icon: TableProperties,
      on: valueBandsOpen,
      flip: () => setValueBandsOpen(!valueBandsOpen),
    },
    footer && {
      label: 'Details below chart',
      text: 'Legend & readouts',
      icon: PanelBottom,
      on: showDetails,
      flip: () => (header ? header.setView : setLocalView)(showDetails ? 'chart' : 'both'),
    },
  ].filter((row): row is ChartToggleRow => !!row)
  const foldToggles = rows.length > 1 && size.width > 0 && size.width < CHART_TOGGLES_FOLD_BELOW_PX
  const foldedToggles = foldToggles && (
    <ToolbarPopover
      label="View options"
      icon={<ListChecks className="size-3.5" />}
      count={rows.filter((row) => row.on).length}
      align="end"
      width={320}
      variant="ghost"
      buttonSize="field"
      buttonClassName="text-muted-foreground"
    >
      {/* minmax(0, 1fr): a grid row's minimum is otherwise its label's full width, which pushed the rows past the
          panel and cut them off instead of ellipsizing. */}
      <div role="group" aria-label="View options" className="grid grid-cols-[minmax(0,1fr)] gap-0.5 p-1.5 text-xs">
        {rows.map(({ label, text, icon: Icon, on, flip }) => (
          <Button
            key={label}
            size="xs"
            variant={on ? 'secondary' : 'ghost'}
            className="w-full justify-start"
            aria-label={label}
            aria-pressed={on}
            onClick={flip}
          >
            <Icon className="size-3.5" aria-hidden />
            <span className="min-w-0 truncate">{text}</span>
            {on && <Check className="ml-auto" aria-hidden />}
          </Button>
        ))}
      </div>
    </ToolbarPopover>
  )
  const switcher = (notice || bandsToggle || valueBandsToggle || detailsToggle) && (
    <>
      {notice}
      {foldToggles ? (
        foldedToggles
      ) : (
        <>
          {bandsToggle}
          {valueBandsToggle}
          {detailsToggle}
        </>
      )}
    </>
  )
  return (
    <div
      ref={ref}
      className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden"
      data-chart-slot
      data-compact={compact || undefined}
      data-chart-view={view}
      // Nothing under the plot: its axis title is the slot's last row, which can share the resize grip's.
      data-axis-at-bottom={(!bandsShown && !showDetails) || undefined}
    >
      {switcher &&
        (header?.target ? (
          createPortal(switcher, header.target)
        ) : (
          <div className="flex shrink-0 items-center justify-end gap-1 pb-1">{switcher}</div>
        ))}
      {/* The plot keeps 160 px (half a short slot) however many bands are open. Neither it nor the bands' scroller
          reserves a scrollbar strip (the app's scrollbar is drawn over the content), so a station sits at the same x
          in both. */}
      <div
        className={`group/chart relative flex min-h-[min(160px,50%)] flex-1 flex-col ${bandsShown ? 'overflow-hidden' : ''}`}
      >
        <ChartViewport className="min-h-0 flex-1" minHeight={1} initialHeight={230}>
          {(height) => (
            <SizedChart height={height}>
              {(width) => (
                <>
                  {children(width, height, foldToggles)}
                  {measurement && (
                    <ChartMeasurementReadout
                      measurement={measurement.reading}
                      frame={{ left: width < 380 ? 48 : 58, right: 16, bottom: 36 }}
                      formatEndpoint={measurement.formatEndpoint}
                      slopes={measurement.slopes}
                    />
                  )}
                </>
              )}
            </SizedChart>
          )}
        </ChartViewport>
      </div>
      {/* Both band sets share one capped scroller, so a short panel keeps its plot; the bands scroll instead. */}
      {bandsShown && (
        <div className="max-h-[45%] min-h-0 shrink overflow-y-auto overscroll-none">
          {bands && bandsOpen && <div className="border-t">{bands.content}</div>}
          {valueBands && valueBandsOpen && <div className="border-t">{valueBands.content}</div>}
        </div>
      )}
      {footer && (
        <div
          className={
            showDetails ? `flex min-h-0 shrink flex-col border-t ${compact ? 'max-h-[45%]' : 'max-h-[50%]'}` : 'hidden'
          }
        >
          <div className="min-h-0 space-y-1 overflow-y-auto overscroll-none px-3 py-2">{footer}</div>
        </div>
      )}
    </div>
  )
}

/** Screen length a tangent needs for its "grade · length" label, and for the grade alone. */
const FULL_GRADE_LABEL_PX = 100
const GRADE_ONLY_LABEL_PX = 40
/** How far along its tangent a grade label may slide from the middle, in order of preference. */
const GRADE_LABEL_SLIDES_PX = [0, 10, -10, 18, -18]
/** The PVI callouts' font size, px. */
const CALLOUT_FONT_PX = 8.5
/** The unseen band round a thin profile line that opens its tooltip, px wide. */
const LINE_HOVER_PX = 10
/** The ditch labels' font size, px, and a grade label's distances off its ditch line, under it first. */
const DITCH_FONT_PX = 8.5
const DITCH_LABEL_OFFSETS_PX = [-12, 5]
/** Least drawn length of one straight ditch grade for its label, px. */
const DITCH_GRADE_MIN_PX = 60
/** Why the profile's ditch lines stop and start (`sectionCodePoints`). */
const DITCH_GAP_NOTE =
  'A ditch is built only where the ground at the road edge is above the road (cut). Gaps are fill, a template with no ditch there, or missing terrain.'

const nearestOf = (stations: RoadStation[], chainage: number) =>
  stations.reduce<RoadStation | undefined>(
    (best, s) => (!best || Math.abs(s.chainage - chainage) < Math.abs(best.chainage - chainage) ? s : best),
    undefined,
  )

function selectWithKeyboard(
  event: KeyboardEvent<SVGSVGElement>,
  station: number,
  length: number,
  onStation: (n: number) => void,
) {
  const amount = event.shiftKey ? 50 : 10
  const next =
    event.key === 'ArrowRight'
      ? station + amount
      : event.key === 'ArrowLeft'
        ? station - amount
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? length
            : null
  if (next !== null) {
    event.preventDefault()
    onStation(clamp(next, 0, length))
  }
}

export function ProfileChart({
  selectedRange,
  analysis,
  alignment,
  station,
  selectedStation,
  onStation,
  onInspectCrossing,
  onVerticalChange,
  onViewRangeChange,
  selectedCulvertId,
  onSelectCulvert,
  terrainOnly = false,
  emptyNote,
  sight,
  gradeLimits,
  junctions,
  onAddControl,
  rangePick,
  onEditGesture,
  sharedXAxis = false,
  sharedMeasurement,
  searchBand,
  onClearSearchBand,
  sheets,
  groundStretches,
  groundJoins,
  regionalCellM,
}: {
  selectedRange?: RoadSelectionRange
  analysis: RoadAnalysis
  alignment: Alignment
  station: number
  /** Imported map sheets read along the road, for the value bands' map rows (`sheetBands.ts`). */
  sheets?: readonly import('./sheetBands').RoadSheet[]
  /** The selected station's record, when it was typed and lies between calculated stations. */
  selectedStation?: RoadStation
  onStation: (chainage: number) => void
  onInspectCrossing?: import('./state/crossingContext').InspectCrossing
  onVerticalChange?: (points: VerticalPoint[]) => void
  onViewRangeChange?: (range: [number, number]) => void
  selectedCulvertId?: string
  onSelectCulvert?: (id: string) => void
  terrainOnly?: boolean
  /** Said in place of the ground note when there is no road to draw (a design with no road yet). */
  emptyNote?: string
  /** The project's design speed and station spacing, for the sight distance band. */
  sight?: SightBandInput
  /** The project's grade rule: tangents over it are drawn red. Absent judges only the road's vertical standards. */
  gradeLimits?: ProfileGradeLimits
  /** Where other project roads meet or cross this one (`profileJunctions.ts`). */
  junctions?: ProfileJunction[]
  /** Add a vertical control, from a junction's **Add control here**. */
  onAddControl?: (control: VerticalControl) => void
  /** While set, a drag on the plot marks a station range (`SectionPaneTools`) instead of moving the station. */
  rangePick?: { range: [number, number] | null; onRange: (range: [number, number]) => void }
  /** Brackets a PVI or tangent drag as one undo step that Escape cancels (`useProfileEditing`). */
  onEditGesture?: (phase: 'start' | 'end' | 'cancel') => void
  /** A grade strip under the profile draws the station axis for both, so the profile leaves it out. */
  sharedXAxis?: boolean
  /** One Shift-click measurement shared with the grade strip under the profile. */
  sharedMeasurement?: ReturnType<typeof useChartMeasurement>
  /** The last profile search's band (`shownSearchBand`), drawn behind the ground and formation. */
  searchBand?: readonly SearchBandSample[] | null
  onClearSearchBand?: () => void
  /** Where the ground comes from which layer, when the road reads more than its terrain (`groundStretches`). */
  groundStretches?: readonly GroundStretch[]
  /** The steps where the ground passes between the terrain and the regional DEM (`groundJoins`). */
  groundJoins?: readonly GroundJoin[]
  /** The regional DEM's cell size, for the shaded stretches' titles. */
  regionalCellM?: number
}) {
  const id = useId().replace(/:/g, '')
  const editable = !terrainOnly && !!onVerticalChange
  const regionalGround = !!groundStretches?.some((stretch) => stretch.layer === 'regional')
  const ownMeasurement = useChartMeasurement(`${alignment.id}:${analysis.length}:${terrainOnly}:${!!rangePick}`)
  const measurement = sharedMeasurement ?? ownMeasurement
  // Under the plot only a hair of room when the strip below carries the station axis.
  const profileBottom = sharedXAxis ? 6 : 36
  const rangeDrag = useRef<number | null>(null)
  const [fixedDomain, setFixedDomain] = useState<Domain | null>(null)
  const [navigation, setNavigation] = useState<{
    alignmentId: string
    station: number
    length: number
    range: [number, number] | null
  }>({ alignmentId: alignment.id, station, length: analysis.length, range: null })
  const [verticalScale, setVerticalScale] = useState('fit')
  if (navigation.alignmentId !== alignment.id) {
    setNavigation({ alignmentId: alignment.id, station, length: analysis.length, range: null })
    setFixedDomain(null)
  } else if (navigation.station !== station || navigation.length !== analysis.length) {
    let range = navigation.range
    if (range) {
      const length = Math.max(1, analysis.length),
        span = Math.min(length, range[1] - range[0])
      if (station < range[0] || station > range[1] || range[1] > length) {
        const start = clamp(station - span / 2, 0, Math.max(0, length - span))
        range = [start, start + span]
      }
    }
    setNavigation({ alignmentId: alignment.id, station, length: analysis.length, range })
  }
  const viewRange = navigation.range
  const setViewRange = (range: [number, number] | null) =>
    setNavigation({ alignmentId: alignment.id, station, length: analysis.length, range })
  const visibleStart = viewRange ? clamp(viewRange[0], 0, Math.max(0, analysis.length - 1)) : 0
  const visibleEnd = viewRange
    ? clamp(viewRange[1], visibleStart + 1, Math.max(1, analysis.length))
    : Math.max(1, analysis.length)
  const points = analysis.stations.map((s) => ({
    x: s.chainage,
    ground: s.groundElevation,
    design: terrainOnly ? null : s.designElevation,
  }))
  // Ground a design file recorded along the centreline, drawn where the terrain has none. Display
  // only: sections and quantities need ground across the road, which the file does not give.
  const fileGround = useMemo(() => {
    const recorded = terrainOnly ? undefined : alignment.fileGround?.points
    if (!recorded || recorded.length < 2) return null
    const series = analysis.stations.map((s) => ({
      x: s.chainage,
      ground: finite(s.groundElevation) ? null : groundAlong(recorded, s.chainage),
      design: null,
    }))
    return series.some((p) => finite(p.ground)) ? series : null
  }, [alignment.fileGround, analysis.stations, terrainOnly])
  const knownGround = fileGround ? points.map((p, k) => ({ ...p, ground: p.ground ?? fileGround[k].ground })) : points
  const hasTerrainGround = points.some((p) => finite(p.ground))
  const ditches = useMemo(() => {
    if (terrainOnly) return []
    const templates = new Map(analysis.engineering?.stations.map((s) => [s.chainage, s.template]))
    const samples = analysis.stations.map((s) => sectionCodePoints(s, templates.get(s.chainage) ?? alignment.template))
    return (['left', 'right'] as const).map((side) => ({
      side,
      points: analysis.stations.map((s, index) => {
        const bottom = samples[index].find((p) => p.code === `${side}-ditch-bottom`)
        return { x: s.chainage, ground: null, design: finite(bottom?.ground) ? bottom!.design : null }
      }),
    }))
  }, [analysis, alignment.template, terrainOnly])
  const ditchRuns = useMemo(
    () => (ditches.length ? ditchStretches(ditches[0].points, ditches[1].points) : []),
    [ditches],
  )
  const ditchTipTexts = useMemo(() => ditchTips(ditchRuns, formatRoadStation), [ditchRuns])
  const [low, high] = extent([
    ...ditches.flatMap((ditch) =>
      ditch.points.filter((p) => p.x >= visibleStart && p.x <= visibleEnd).map((p) => p.design),
    ),
    ...knownGround
      .filter(
        (p, index) =>
          (p.x >= visibleStart && p.x <= visibleEnd) ||
          (p.x < visibleStart && knownGround[index + 1]?.x > visibleStart) ||
          (p.x > visibleEnd && knownGround[index - 1]?.x < visibleEnd),
      )
      .flatMap((p) => [p.ground, p.design]),
    ...(terrainOnly
      ? []
      : alignment.vertical
          .filter((v) => v.chainage >= visibleStart && v.chainage <= visibleEnd)
          .map((v) => v.elevation)),
  ])
  const domain: Domain = fixedDomain ?? [visibleStart, visibleEnd, low, high]
  const lastNotified = useRef<{ alignmentId: string; start: number; end: number } | null>(null)
  const rangeStart = domain[0],
    rangeEnd = domain[1]
  useEffect(() => {
    if (!onViewRangeChange) return
    const previous = lastNotified.current
    if (previous?.alignmentId === alignment.id && previous.start === rangeStart && previous.end === rangeEnd) return
    lastNotified.current = { alignmentId: alignment.id, start: rangeStart, end: rangeEnd }
    onViewRangeChange([rangeStart, rangeEnd])
  }, [alignment.id, rangeStart, rangeEnd, onViewRangeChange])
  const zoom = (factor: number) => {
    const length = Math.max(1, analysis.length),
      span = clamp((visibleEnd - visibleStart) * factor, Math.min(10, length), length)
    const centre = station >= visibleStart && station <= visibleEnd ? station : (visibleStart + visibleEnd) / 2
    const start = clamp(centre - span / 2, 0, Math.max(0, length - span))
    setViewRange(span >= length ? null : [start, start + span])
  }
  const pan = (direction: number) => {
    const span = visibleEnd - visibleStart,
      start = clamp(visibleStart + (direction * span) / 2, 0, Math.max(0, analysis.length - span))
    setViewRange([start, start + span])
  }
  // Wheel and trackpad: zoom about the pointer's chainage; horizontal scroll (or Shift+wheel) pans.
  // A native, non-passive listener so the page does not scroll while the pointer is on the chart.
  const wheelState = useRef({ visibleStart, visibleEnd, length: analysis.length, setViewRange })
  useEffect(() => {
    wheelState.current = { visibleStart, visibleEnd, length: analysis.length, setViewRange }
  })
  const [wheelSvg, setWheelSvg] = useState<SVGSVGElement | null>(null)
  useEffect(() => {
    if (!wheelSvg) return
    const onWheel = (event: WheelEvent) => {
      const state = wheelState.current
      const length = Math.max(1, state.length)
      const span = state.visibleEnd - state.visibleStart
      const box = wheelSvg.getBoundingClientRect()
      const left = box.width < 380 ? 48 : 58
      const fraction = clamp((event.clientX - box.left - left) / Math.max(1, box.width - left - 16), 0, 1)
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY) || event.shiftKey) {
        if (span >= length - 1e-6) return
        event.preventDefault()
        const delta = ((event.shiftKey ? event.deltaY : event.deltaX) / Math.max(1, box.width)) * span
        const start = clamp(state.visibleStart + delta, 0, Math.max(0, length - span))
        state.setViewRange([start, start + span])
        return
      }
      event.preventDefault()
      const anchor = state.visibleStart + fraction * span
      // Pinch arrives as ctrl+wheel with small deltas: scale it up to match a wheel notch.
      const factor = Math.exp(clamp(event.deltaY, -200, 200) * (event.ctrlKey ? 0.01 : 0.0025))
      const next = clamp(span * factor, Math.min(10, length), length)
      if (next >= length - 1e-6) return state.setViewRange(null)
      const start = clamp(anchor - fraction * next, 0, Math.max(0, length - next))
      state.setViewRange([start, start + next])
    }
    wheelSvg.addEventListener('wheel', onWheel, { passive: false })
    return () => wheelSvg.removeEventListener('wheel', onWheel)
  }, [wheelSvg])
  const active =
    selectedStation ??
    analysis.stations.reduce<RoadStation | undefined>(
      (best, s) => (!best || Math.abs(s.chainage - station) < Math.abs(best.chainage - station) ? s : best),
      undefined,
    )
  const sorted = terrainOnly ? [] : [...alignment.vertical].sort((a, b) => a.chainage - b.chainage)
  const editing = useProfileEditing({
    sorted,
    editable,
    roadLength: analysis.length,
    controls: alignment.verticalControls,
    onVerticalChange,
    onStation,
    freezeDomain: setFixedDomain,
    junctions: terrainOnly ? undefined : junctions,
    onAddControl: editable ? onAddControl : undefined,
    onEditGesture,
  })
  const curves = terrainOnly
    ? []
    : (() => {
        try {
          return verticalCurveSummary(alignment)
        } catch {
          return []
        }
      })()
  const edit = (id: string, chainage: number, elevation: number, original = sorted) => {
    if (!onVerticalChange) return
    const index = original.findIndex((p) => p.id === id)
    if (index < 0) return
    const placed = constrainPviDrag(original, index, chainage, elevation, analysis.length)
    onVerticalChange(
      original.map((p) =>
        p.id === id
          ? {
              ...p,
              chainage: Math.round(placed.chainage * 100) / 100,
              elevation: Math.round(placed.elevation * 100) / 100,
            }
          : p,
      ),
    )
    onStation(placed.chainage)
  }
  const tangents = useMemo(
    () => (terrainOnly ? [] : tangentGrades(alignment, analysis.length, gradeLimits)),
    [terrainOnly, alignment, analysis.length, gradeLimits],
  )
  const troubleIds = new Set(tangents.filter(isGradeTrouble).map((t) => t.id))
  const curvePointList = useMemo(
    () => (terrainOnly ? [] : curvePoints(alignment, analysis.length, analysis.engineering?.culverts)),
    [terrainOnly, alignment, analysis.length, analysis.engineering?.culverts],
  )
  // The PVI the editing hook is dragging, from the press, so the readout shows before the first move.
  const draggedPviId = !terrainOnly ? (editing.draggedPviId ?? undefined) : undefined
  const dragReadout = draggedPviId ? pviDragReadout(analysis, alignment, draggedPviId) : null
  const profileGrades = analysis.stations.map((s) => s.gradePercent).filter(finite)
  const first = analysis.stations.find((s) => finite(terrainOnly ? s.groundElevation : s.designElevation))
  const last = [...analysis.stations].reverse().find((s) => finite(terrainOnly ? s.groundElevation : s.designElevation))
  // Length, maximum grade and the elevation range already show in the header tiles and on the
  // axes; the footer adds only what appears nowhere else.
  const roadStats = [
    first && last
      ? `Elev diff ${format(((terrainOnly ? last.groundElevation : last.designElevation) ?? 0) - ((terrainOnly ? first.groundElevation : first.designElevation) ?? 0))} m`
      : null,
    profileGrades.length ? `Min grade ${format(Math.min(...profileGrades.map(Math.abs)), 2)}%` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const failingCurve = (chainage: number) =>
    (analysis.verticalChecks ?? []).some(
      (check) => (check.kind === 'k' || check.kind === 'curve-length') && Math.abs(check.chainage - chainage) < 0.01,
    )
  // In a panel, zoom and vertical scale sit in its header beside the panel toggles, so the plot
  // starts right under the title. Without one they float over the chart's top edge.
  const header = useContext(ChartHeaderContext)
  const headerControls = header?.controls ?? null
  // The plot's top margin: room for the floating bar, or just the top tick label.
  const profileTop = headerControls ? 14 : 30
  // Grow to a tappable size on touch screens; the mouse layout stays compact.
  const control = headerControls
    ? 'h-8 min-w-8 px-1.5 text-sm leading-none'
    : 'h-5 min-w-5 rounded-md px-1 text-3xs leading-none touch:h-8 touch:min-w-8 touch:text-xs'
  // Each control shows only while it can act: the full-road view needs no pan, reset or range
  // readout (the axis already says it), which keeps the bar small enough for a narrow pane.
  const zoomed = viewRange !== null
  const canPanBack = zoomed && visibleStart > 0
  const canPanForward = zoomed && visibleEnd < analysis.length
  // Pan arrows sit on the plot's own left and right edges, where the hidden road continues.
  const edge =
    'pointer-events-auto absolute flex h-10 w-5 -translate-y-1/2 items-center justify-center rounded-md border bg-background/80 text-muted-foreground opacity-70 shadow-sm backdrop-blur-sm transition-opacity hover:text-foreground hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring touch:h-12 touch:w-8 [&_svg]:size-3.5'
  const toolbar = (exaggeration: number, width: number, frame: ReturnType<typeof chartFrame>, folded: boolean) => {
    // A narrow header gives the view picker room first: a shorter scale label, then no + and −.
    const shortScale = width < PROFILE_SHORT_SCALE_BELOW_PX
    const bar = (
      <div
        role="toolbar"
        aria-label="Profile view"
        className={
          headerControls
            ? 'flex shrink-0 items-center gap-0.5 text-xs text-muted-foreground'
            : 'pointer-events-auto flex shrink-0 items-center gap-0.5 rounded-md border bg-background/90 p-0.5 text-3xs text-muted-foreground shadow-sm backdrop-blur-sm'
        }
      >
        {/* In the header it shares the row with the panel title, so it waits for a wide panel. */}
        {zoomed && width >= (headerControls ? 720 : 420) && (
          <span className="px-1 tabular-nums" data-testid="road-profile-range">
            {formatRoadStation(visibleStart)}–{formatRoadStation(visibleEnd)}
          </span>
        )}
        {/* Folded, the snap toggle is a row of the header's View options. */}
        {!folded && editing.snapToggle(control)}
        {/* A narrow pane keeps Fit (shown while zoomed) as the way back; the wheel and a pinch zoom. */}
        {width >= PROFILE_ZOOM_BUTTONS_FROM_PX && (
          <>
            <Button
              className={control}
              size="sm"
              variant="ghost"
              aria-label="Zoom profile in"
              onClick={() => zoom(0.5)}
            >
              +
            </Button>
            <Button
              className={control}
              size="sm"
              variant="ghost"
              aria-label="Zoom profile out"
              disabled={!zoomed}
              onClick={() => zoom(2)}
            >
              −
            </Button>
          </>
        )}
        {(zoomed || verticalScale !== 'fit') && (
          <Button
            className={control}
            size="sm"
            variant="ghost"
            aria-label="Fit full road profile"
            onClick={() => {
              setViewRange(null)
              setVerticalScale('fit')
            }}
          >
            Fit
          </Button>
        )}
        <RoadSelect
          ariaLabel="Profile vertical exaggeration"
          title={`Vertical exaggeration${verticalScale === 'fit' ? ` · auto ×${format(exaggeration, 1)}` : ''} · display only`}
          className={
            headerControls
              ? 'h-8 rounded-md border-0 bg-transparent px-1.5 text-xs text-foreground'
              : 'h-5 rounded-md border-0 bg-transparent px-0.5 text-3xs text-foreground touch:h-8 touch:text-xs'
          }
          value={verticalScale}
          onValueChange={(value) => setVerticalScale(value)}
          options={[
            {
              value: 'fit',
              label: `Auto (×${format(exaggeration, 1)})`,
              selectedLabel: shortScale ? (
                `×${format(exaggeration, exaggeration >= 10 ? 0 : 1)}`
              ) : (
                <>
                  V ×{format(exaggeration, exaggeration >= 10 ? 0 : 1)}{' '}
                  <span className="text-muted-foreground">auto</span>
                </>
              ),
            },
            { value: '1', label: '×1 · true scale', selectedLabel: shortScale ? '×1' : 'V ×1' },
            ...['2', '5', '10'].map((value) => ({
              value,
              label: `×${value}`,
              selectedLabel: shortScale ? `×${value}` : `V ×${value}`,
            })),
          ]}
        />
        {/* Separates the chart's own controls from the panel's toggles after it. */}
        {headerControls && <span aria-hidden className="mx-1 h-5 w-px bg-border" />}
      </div>
    )
    return (
      <>
        {headerControls ? (
          createPortal(bar, headerControls)
        ) : (
          <div className="pointer-events-none absolute inset-x-1 top-0.5 flex justify-end">{bar}</div>
        )}
        {canPanBack && (
          <button
            type="button"
            className={edge}
            style={{ left: frame.left + 2, top: frame.top + frame.plotHeight / 2 }}
            aria-label="Pan profile backward"
            title="Pan back"
            onClick={() => pan(-1)}
          >
            <ChevronLeft aria-hidden />
          </button>
        )}
        {canPanForward && (
          <button
            type="button"
            className={edge}
            style={{ right: frame.right + 2, top: frame.top + frame.plotHeight / 2 }}
            aria-label="Pan profile forward"
            title="Pan forward"
            onClick={() => pan(1)}
          >
            <ChevronRight aria-hidden />
          </button>
        )}
      </>
    )
  }
  const handleMove = (event: PointerEvent<SVGSVGElement>, displayedDomain: Domain) => {
    const [chainage, elevation] = eventValue(event, event.currentTarget, displayedDomain, profileTop, profileBottom)
    if (measurement.move(event, chainage)) return
    if (rangeDrag.current !== null) {
      if (Math.abs(chainage - rangeDrag.current) > 1e-6)
        rangePick?.onRange([Math.min(rangeDrag.current, chainage), Math.max(rangeDrag.current, chainage)])
      return
    }
    const scale = metresPerPixel(event.currentTarget, displayedDomain, profileTop, profileBottom)
    if (editing.move(event, chainage, elevation, scale)) return
    if (event.buttons === 1) onStation(chainage)
  }
  return (
    <ChartSlot
      settings={editing.snapRow ? [editing.snapRow] : undefined}
      measurement={
        !rangePick
          ? {
              reading: measurement,
              formatEndpoint: formatRoadStation,
              slopes: (start, end) => [
                { label: 'Avg ground slope', percent: averageSlopePercent(points, 'ground', start, end) },
                ...(!terrainOnly
                  ? [{ label: 'Avg formation grade', percent: averageSlopePercent(points, 'design', start, end) }]
                  : []),
              ],
            }
          : undefined
      }
      bands={{
        label: terrainOnly ? 'Ground grade & distance bands' : 'Grade, curve, template & material bands',
        content: (
          <>
            <EngineeringBands
              analysis={analysis}
              alignment={alignment}
              station={station}
              onStation={onStation}
              terrainOnly={terrainOnly}
              range={[domain[0], domain[1]]}
              sight={terrainOnly ? undefined : sight}
            />
            {!terrainOnly && sight && (
              <SightDistanceBand
                analysis={analysis}
                alignment={alignment}
                sight={sight}
                station={station}
                onStation={onStation}
                range={[domain[0], domain[1]]}
              />
            )}
          </>
        ),
      }}
      valueBands={{
        label: 'Value bands',
        storageKey: 'pgmaps-road-profile-value-bands',
        content: (
          <ProfileValueBands
            analysis={analysis}
            alignment={alignment}
            start={domain[0]}
            end={domain[1]}
            station={station}
            onStation={onStation}
            terrainOnly={terrainOnly}
            sheets={sheets}
          />
        ),
      }}
      footer={
        <>
          <AnalysisFigureButton
            build={() =>
              plots.lines('Road elevation', 'Chainage (m)', 'Elevation (m)', [
                { name: 'Ground', points: points.map((p) => [p.x, p.ground]) },
                ...(!terrainOnly ? [{ name: 'Design', points: points.map((p) => [p.x, p.design] as const) }] : []),
              ])
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Legend
              items={
                terrainOnly
                  ? [{ label: 'Ground', color: ROAD_CHART_COLORS.ground }]
                  : [
                      ...(hasTerrainGround || !fileGround
                        ? [{ label: 'Ground', color: ROAD_CHART_COLORS.ground }]
                        : []),
                      ...(fileGround
                        ? [
                            {
                              label: 'Ground · design file',
                              color: ROAD_CHART_COLORS.ground,
                              swatch: 'dashed' as const,
                            },
                          ]
                        : []),
                      ...(regionalGround
                        ? [{ label: 'Ground · regional DEM (dotted)', color: '#2563eb', swatch: 'area' as const }]
                        : []),
                      {
                        label: alignment.vertical.length ? 'Formation' : 'Formation · follows ground',
                        color: ROAD_CHART_COLORS.design,
                      },
                      { label: 'Cut', color: ROAD_CHART_COLORS.cut, swatch: 'area' as const },
                      { label: 'Fill', color: ROAD_CHART_COLORS.fill, swatch: 'area' as const },
                      ...(ditches.some((ditch) => ditch.points.some((p) => finite(p.design)))
                        ? [
                            {
                              label: 'L/R ditch bottoms (cut only)',
                              color: ROAD_CHART_COLORS.ditch,
                              swatch: 'dashed' as const,
                              note: `Left dashed, right dotted. ${DITCH_GAP_NOTE}`,
                            },
                          ]
                        : []),
                      ...(searchBand ? [{ label: 'Search band', color: SEARCH_BAND_COLOR }] : []),
                    ]
              }
            />
            {!terrainOnly && searchBand && onClearSearchBand && (
              <Button
                size="2xs"
                variant="ghost"
                onClick={onClearSearchBand}
                data-testid="road-profile-search-band-clear"
              >
                Clear search band
              </Button>
            )}
            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-2xs tabular-nums text-muted-foreground">
              <span>
                {formatRoadStation(active?.chainage ?? station)} · {format(active?.gradePercent)}% · ground{' '}
                {format(active?.groundElevation)} m
              </span>
              {roadStats && (
                <span data-testid="road-profile-summary" title="Whole road, start to end">
                  Road: {roadStats}
                </span>
              )}
            </div>
          </div>
        </>
      }
    >
      {(width, height, folded) => {
        const frame = chartFrame(width, height, domain, profileTop, profileBottom)
        const targetScale = verticalScale === 'fit' ? 1 : Number(verticalScale)
        const halfSpan = ((domain[1] - domain[0]) * frame.plotHeight) / frame.plotWidth / (2 * targetScale)
        const displayedDomain: Domain =
          fixedDomain ??
          (verticalScale === 'fit'
            ? domain
            : [domain[0], domain[1], (low + high) / 2 - halfSpan, (low + high) / 2 + halfSpan])
        const f = chartFrame(width, height, displayedDomain, profileTop, profileBottom)
        const actualExaggeration =
          f.plotHeight /
          (displayedDomain[3] - displayedDomain[2]) /
          (f.plotWidth / (displayedDomain[1] - displayedDomain[0]))
        // Dense profiles (an optimized line, a zoomed-out long road) drop annotation before data:
        // curve bands and labels go first, then callouts thin out, then the PVI handles shrink.
        const pviXs = sorted
          .filter((p) => p.chainage >= displayedDomain[0] && p.chainage <= displayedDomain[1])
          .map((p) => f.x(p.chainage))
        const gaps = pviXs
          .slice(1)
          .map((x, i) => x - pviXs[i])
          .sort((a, b) => a - b)
        const typicalGap = gaps.length ? gaps[Math.floor(gaps.length / 2)] : Infinity
        const dense = typicalGap < 44
        const labelledCurves = new Set<string>()
        let lastLabelX = -Infinity
        if (!dense)
          for (const curve of curves) {
            const x = f.x(curve.chainage)
            if (x - lastLabelX < 96) continue
            labelledCurves.add(curve.pviId)
            lastLabelX = x
          }
        const calloutCandidates: { id: string; chainage: number }[] = []
        let lastCalloutX = -Infinity
        for (const p of sorted) {
          if (p.chainage < displayedDomain[0] || p.chainage > displayedDomain[1]) continue
          const x = f.x(p.chainage)
          if (x - lastCalloutX < 30) continue
          calloutCandidates.push({ id: p.id, chainage: p.chainage })
          lastCalloutX = x
        }
        // Curve points and PVI callouts share one row of rotated labels, spaced by what fits at this
        // zoom (`planProfileMarks`): a long road shows its flagged sags and a few stations, not all.
        const marks = planProfileMarks({
          points: curvePointList,
          callouts: calloutCandidates,
          x: f.x,
          domain: [displayedDomain[0], displayedDomain[1]],
        })
        const calloutIds = marks.callouts
        const handleRadius = typicalGap < 18 ? 3.5 : typicalGap < 30 ? 4.5 : 6
        // A profile with a PVI at every station (Full bench writes one) draws as a row of overlapping
        // rings. Where they crowd, draw a handle only every PVI_HANDLE_MIN_GAP_PX, plus the ends and the
        // selected one; the grade line is unchanged and zooming in brings every handle back.
        const shownPviIds = new Set<string>()
        {
          const visible = sorted.filter((p) => p.chainage >= displayedDomain[0] && p.chainage <= displayedDomain[1])
          let lastX = -Infinity
          visible.forEach((p, i) => {
            const x = f.x(p.chainage)
            const keep =
              typicalGap >= PVI_HANDLE_MIN_GAP_PX ||
              i === 0 ||
              i === visible.length - 1 ||
              p.id === editing.selectedId ||
              x - lastX >= PVI_HANDLE_MIN_GAP_PX
            if (!keep) return
            shownPviIds.add(p.id)
            lastX = x
          })
        }
        // Ground grades split by the room on screen; design tangents stay PVI to PVI.
        const gradeSpans = profileGradeSpans(analysis, alignment, terrainOnly, {
          range: [displayedDomain[0], displayedDomain[1]],
          plotWidthPx: f.plotWidth,
        })
        // One placement pass for every text label on the plot (`profileLabelLayout.ts`): the station
        // flag first, then red grades, junctions whose level differs, other grades, other junctions.
        // A label that would cover a higher one is left to its tooltip.
        const plotBox: LabelBox = { left: f.left, top: f.top, right: width - f.right, bottom: height - f.bottom }
        const stationFlipped = f.x(station) > width - f.right - 70
        const stationText = formatRoadStation(active?.chainage ?? station)
        const shownJunctions = (terrainOnly ? [] : (junctions ?? [])).filter(
          (j) => j.chainage >= displayedDomain[0] && j.chainage <= displayedDomain[1],
        )
        const junctionMarks = shownJunctions.map((j) => ({
          j,
          x: f.x(j.chainage),
          y: junctionMarkerY(f, j, height, f.bottom),
        }))
        type PlacedLabel =
          | { kind: 'station' }
          | { kind: 'grade'; x: number; y: number; angle: number; text: string }
          | { kind: 'junction'; placement: JunctionLabelPlacement }
          | { kind: 'culvert'; x: number; y: number; anchor: 'start' | 'end'; text: string }
          | { kind: 'ditch'; x: number; y: number; angle: number; anchor: 'start' | 'middle' | 'end'; text: string }
        const labelCandidates: LabelCandidate<PlacedLabel>[] = [
          {
            id: 'station',
            priority: 100,
            options: [
              {
                box: textBox(
                  f.x(station) + (stationFlipped ? -4 : 4),
                  f.top + 10,
                  stationText,
                  9.5,
                  stationFlipped ? 'end' : 'start',
                ),
                value: { kind: 'station' },
              },
            ],
          },
        ]
        // Vertical-curve labels sit over their PVI outside this pass; culvert tags and the rotated
        // BVC/EVC labels (`ProfileCurvePoints`) keep clear of them.
        const vcLabelBoxes = curves.flatMap((curve) => {
          if (!labelledCurves.has(curve.pviId)) return []
          const p = sorted.find((item) => item.id === curve.pviId)
          if (!p || p.chainage < displayedDomain[0] || p.chainage > displayedDomain[1]) return []
          const text = `${curve.valid ? 'VC' : 'Unfitted VC'} ${format(curve.length, 0)}${curve.k === null ? '' : ` K=${format(curve.k)}`}`
          return [textBox(f.x(p.chainage), Math.max(f.top + 10, f.y(p.elevation) - 13), text, 9, 'middle')]
        })
        const annotationFrame = {
          x: f.x,
          y: f.y,
          top: f.top,
          bottom: height - f.bottom,
          left: f.left,
          right: width - f.right,
        }
        // A PVI callout reads up from the station axis: a PVI low on the plot leaves room for its
        // station only, or for nothing, before the text runs behind its own handle.
        const callouts = sorted
          .filter((p) => calloutIds.has(p.id))
          .map((p) => ({
            p,
            // Left of its line, but right of it at the plot's left edge, where the axis numbers are.
            textX: f.x(p.chainage) - 3 - CALLOUT_FONT_PX < f.left ? f.x(p.chainage) + 10 : f.x(p.chainage) - 3,
            label: fittingText(
              [`${formatRoadStation(p.chainage)} · ${format(p.elevation, 2)}`, formatRoadStation(p.chainage)],
              CALLOUT_FONT_PX,
              height - f.bottom - 4 - Math.max(f.top, f.y(p.elevation) + handleRadius + 2),
            ),
          }))
        // The upright labels, which are placed outside this pass: grade and ditch labels keep clear
        // of them, and a red grade does when it can.
        const uprights: LabelBox[] = [
          ...curveLabelBoxes(curvePointList, annotationFrame, marks, vcLabelBoxes),
          ...callouts.flatMap(({ label, textX }) =>
            label
              ? [
                  {
                    left: textX - CALLOUT_FONT_PX,
                    right: textX + 3,
                    top: height - f.bottom - 4 - textWidthPx(label, CALLOUT_FONT_PX),
                    bottom: height - f.bottom,
                  },
                ]
              : [],
          ),
        ]
        const gradeLine = terrainOnly ? ('ground' as const) : ('design' as const)
        for (const span of gradeSpans) {
          // Label the part of the span on screen, so a long tangent keeps its grade when zoomed in.
          const from = Math.max(span.start, displayedDomain[0]),
            to = Math.min(span.end, displayedDomain[1])
          const spanPx = f.x(to) - f.x(from)
          // A tangent too short on screen for "grade · length" still shows its grade.
          if (spanPx <= GRADE_ONLY_LABEL_PX) continue
          // On the line as drawn: the nearest station's level put a steep tangent's label off its line.
          const level = (chainage: number) => {
            const drawn = lineLevelAt(points, gradeLine, chainage)
            if (drawn !== null) return drawn
            const nearest = nearestOf(analysis.stations, chainage)
            return terrainOnly ? nearest?.groundElevation : nearest?.designElevation
          }
          const midpoint = (from + to) / 2
          const elevation = level(midpoint),
            a = level(from + (to - from) * 0.25),
            b = level(from + (to - from) * 0.75)
          if (!finite(elevation)) continue
          // Label along the drawn tangent, as on a plotted profile sheet.
          const angle =
            finite(a) && finite(b)
              ? (Math.atan2(f.y(b) - f.y(a), f.x(from + (to - from) * 0.75) - f.x(from + (to - from) * 0.25)) * 180) /
                Math.PI
              : 0
          // The middle of the tangent, then a little along it either way, off an upright label at its end.
          const along = (angle * Math.PI) / 180
          const spots = GRADE_LABEL_SLIDES_PX.flatMap((slide) =>
            gradeLabelSpots(f.x(midpoint) + slide * Math.cos(along), f.y(elevation) + slide * Math.sin(along), angle),
          ).map((spot) => ({ x: spot.x, y: clamp(spot.y, f.top + 10, height - f.bottom - 4) }))
          const short = span.label.split(' · ')[0]
          const texts = spanPx > FULL_GRADE_LABEL_PX && short !== span.label ? [span.label, short] : [short]
          labelCandidates.push({
            id: span.id,
            priority: troubleIds.has(span.id) ? 90 : 70,
            // Under an upright label a grade can lose its sign: better left to the line's tooltip. A red one stays.
            avoid: troubleIds.has(span.id) ? undefined : uprights,
            options: clearFirst(
              texts.flatMap((text) =>
                spots.map(({ x, y }) => ({
                  box: rotatedTextBox(x, y, text, 9, angle),
                  value: { kind: 'grade' as const, x, y, angle, text },
                })),
              ),
              uprights,
            ),
          })
        }
        for (const { j, x, y } of junctionMarks) {
          const baseline = y + 3
          labelCandidates.push({
            id: `junction-${j.id}`,
            priority: junctionDifferenceShown(j.difference) ? 80 : 60,
            // Beside the diamond, then over or under it and further out in tiers (the ground line
            // beside it is where grade labels sit), each with the full name before the short one.
            options: junctionLabelNames(j.otherRoadName).flatMap((name) => {
              const text = junctionLabelText(j, name)
              return (
                [
                  [x + 8, baseline, 'start'],
                  [x - 8, baseline, 'end'],
                  [x + 3, y - 9, 'start'],
                  [x - 3, y - 9, 'end'],
                  [x + 3, y + 16, 'start'],
                  [x - 3, y + 16, 'end'],
                  [x + 3, y - 21, 'start'],
                  [x - 3, y - 21, 'end'],
                  [x + 3, y + 28, 'start'],
                  [x - 3, y + 28, 'end'],
                  [x + 3, y - 33, 'start'],
                  [x - 3, y - 33, 'end'],
                ] as const
              ).map(([labelX, labelY, anchor]) => ({
                box: textBox(labelX, labelY, text, JUNCTION_LABEL_FONT_PX, anchor),
                value: { kind: 'junction' as const, placement: { x: labelX, y: labelY, anchor, text } },
              }))
            }),
          })
        }
        // Culvert tags ("600 mm · cover 1.42 m") place last, so no label above moves for them, and
        // step aside for the vertical-curve labels, which keep their place over their PVI. A tag with
        // no room is left to its tooltip like any other label.
        const culvertTags = new Map<
          string,
          {
            x: number
            y: number
            markerY: number
            text: string
            mark: ReturnType<typeof culvertProfileMark> | undefined
          }
        >()
        if (!terrainOnly)
          (analysis.engineering?.culverts ?? []).forEach((culvert, culvertIndex, culverts) => {
            if (culvert.chainage < displayedDomain[0] || culvert.chainage > displayedDomain[1]) return
            const s = nearestOf(analysis.stations, culvert.chainage)
            const elevation = s?.designElevation ?? s?.groundElevation
            if (!finite(elevation)) return
            const x = f.x(culvert.chainage),
              y = f.y(elevation)
            const before = culverts
              .slice(0, culvertIndex)
              .filter((c) => Math.abs(c.chainage - culvert.chainage) < 0.001).length
            const grouped = culverts.filter((c) => Math.abs(c.chainage - culvert.chainage) < 0.001).length
            const lift = 12 + before * 19
            const markerY = y - f.top > grouped * 19 + 8 ? y - lift : y + lift
            const design = alignment.engineering?.culverts.find((c) => c.id === culvert.id)
            const mark = design ? culvertProfileMark(culvert, design, f.x, f.y) : undefined
            const sizeText = design
              ? culvertShapeOf(design) === 'round' && culvertBarrels(design) === 1
                ? `${Math.round(design.diameterM * 1000)} mm`
                : culvertSizeText(design)
              : 'Culvert'
            const detail = !mark
              ? ''
              : !mark.opening
                ? ' · inverts not entered'
                : mark.centreCoverM !== null
                  ? ` · cover ${fixedText(mark.centreCoverM, 2)} m`
                  : ''
            const text = `${sizeText}${detail}${selectedCulvertId === culvert.id ? ' · selected' : ''}`
            culvertTags.set(culvert.id, { x, y, markerY, text, mark })
            const up = markerY < y ? -1 : 1
            labelCandidates.push({
              id: `culvert-${culvert.id}`,
              priority: selectedCulvertId === culvert.id ? 66 : 65,
              options: [0, 1, 2, 3].flatMap((tier) =>
                (['start', 'end'] as const).map((anchor) => {
                  const labelX = anchor === 'start' ? x + 7 : x - 7,
                    labelY = markerY + up * tier * 12
                  return {
                    box: textBox(labelX, labelY, text, 9, anchor),
                    value: { kind: 'culvert' as const, x: labelX, y: labelY, anchor, text },
                  }
                }),
              ),
            })
          })
        // Ditch grades and ends go last of all, and only on a stretch drawn long enough to read them:
        // zooming in brings the rest. Its tooltip always has them.
        const shownDitches = ditchRuns.filter((d) => d.end >= displayedDomain[0] && d.start <= displayedDomain[1])
        const visiblePx = (start: number, end: number) =>
          f.x(Math.min(end, displayedDomain[1])) - f.x(Math.max(start, displayedDomain[0]))
        const labelledDitches = shownDitches.filter((d) => visiblePx(d.start, d.end) >= DITCH_LABEL_MIN_PX)
        if (labelledDitches.length) {
          const rangeSpan = displayedDomain[1] - displayedDomain[0]
          const along = (line: readonly Point[], key: 'ground' | 'design') =>
            lineBoxes(
              (px) => {
                const level = lineLevelAt(line, key, displayedDomain[0] + ((px - f.left) / f.plotWidth) * rangeSpan)
                return level === null ? null : f.y(level)
              },
              f.left,
              f.left + f.plotWidth,
            )
          const lines = [
            ...along(points, 'design'),
            ...along(knownGround, 'ground'),
            ...ditches.flatMap((ditch) => along(ditch.points, 'design')),
          ]
          for (const ditch of labelledDitches) {
            ditch.pieces.forEach((piece, index) => {
              if (visiblePx(piece.start, piece.end) < DITCH_GRADE_MIN_PX) return
              const middle = (Math.max(piece.start, displayedDomain[0]) + Math.min(piece.end, displayedDomain[1])) / 2
              const level =
                piece.startLevel +
                ((piece.endLevel - piece.startLevel) * (middle - piece.start)) / (piece.end - piece.start)
              const angle =
                (Math.atan2(f.y(piece.endLevel) - f.y(piece.startLevel), f.x(piece.end) - f.x(piece.start)) * 180) /
                Math.PI
              const text = ditchGradeLabel(ditch.side, piece.gradePercent)
              labelCandidates.push({
                id: `ditch-${ditch.id}-grade-${index}`,
                priority: 52,
                avoid: uprights,
                options: gradeLabelSpots(f.x(middle), f.y(level), angle, DITCH_LABEL_OFFSETS_PX).map(({ x, y }) => ({
                  box: rotatedTextBox(x, y, text, DITCH_FONT_PX, angle),
                  value: { kind: 'ditch' as const, x, y, angle, anchor: 'middle' as const, text },
                })),
              })
            })
            // An end's label goes into the gap beyond it first, where there is no ditch line to cover.
            for (const [end, chainage, level] of [
              ['start', ditch.start, ditch.startLevel],
              ['end', ditch.end, ditch.endLevel],
            ] as const) {
              if (chainage < displayedDomain[0] || chainage > displayedDomain[1]) continue
              const out = end === 'start' ? -1 : 1
              const outward = end === 'start' ? ('end' as const) : ('start' as const),
                inward = end === 'start' ? ('start' as const) : ('end' as const)
              labelCandidates.push({
                id: `ditch-${ditch.id}-${end}`,
                priority: 50,
                avoid: [...uprights, ...lines],
                options: ditchEndLabels(chainage, level, formatRoadStation).flatMap((text) =>
                  (
                    [
                      [out * 6, 3, outward],
                      [out * 4, 13, outward],
                      [out * -2, 15, inward],
                      [out * 4, -7, outward],
                      [out * -2, 25, inward],
                    ] as const
                  ).map(([dx, dy, anchor]) => {
                    const x = f.x(chainage) + dx,
                      y = f.y(level) + dy
                    return {
                      box: textBox(x, y, text, DITCH_FONT_PX, anchor),
                      value: { kind: 'ditch' as const, x, y, angle: 0, anchor, text },
                    }
                  }),
                ),
              })
            }
          }
        }
        const placedLabels = placeLabels(labelCandidates, {
          bounds: plotBox,
          obstacles: [
            ...vcLabelBoxes,
            // The diamond's own extent: its label starts 8 px out, clear of it by the placement gap.
            ...junctionMarks.map(({ x, y }) => ({ left: x - 6, top: y - 6, right: x + 6, bottom: y + 6 })),
            ...sorted
              .filter((p) => p.chainage >= displayedDomain[0] && p.chainage <= displayedDomain[1])
              .map((p) => {
                const x = f.x(p.chainage),
                  y = f.y(p.elevation),
                  r = handleRadius + 1
                return { left: x - r, top: y - r, right: x + r, bottom: y + r }
              }),
          ],
        })
        const junctionLabels = new Map<string, JunctionLabelPlacement>()
        for (const { j } of junctionMarks) {
          const placed = placedLabels.get(`junction-${j.id}`)
          if (placed?.kind === 'junction') junctionLabels.set(j.id, placed.placement)
        }
        // Crossings a project road already marks as a junction are drawn once, as the junction; the
        // rest share a tick where they fall within a few pixels of each other.
        const crossingGroups = clusterByPixels(
          analysis.crossings.filter(
            (crossing) =>
              crossing.chainage >= displayedDomain[0] &&
              crossing.chainage <= displayedDomain[1] &&
              !shownJunctions.some(
                (j) =>
                  j.otherContextIds?.includes(crossing.featureId) &&
                  Math.abs(j.chainage - crossing.chainage) <= 2 * JUNCTION_SNAP_M,
              ),
          ),
          (crossing) => f.x(crossing.chainage),
          CROSSING_CLUSTER_PX,
        )
        return (
          <>
            <svg
              ref={setWheelSvg}
              width={width}
              height={height}
              className="select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
              data-testid="road-profile-chart"
              data-terrain-only={terrainOnly}
              data-station={active?.chainage ?? station}
              data-range-start={displayedDomain[0]}
              data-range-end={displayedDomain[1]}
              data-vertical-exaggeration={actualExaggeration}
              data-range-pick={!!rangePick}
              role="group"
              tabIndex={0}
              aria-label={`${terrainOnly ? 'Terrain' : 'Road'} longitudinal profile. Click or drag to inspect; left and right arrows select station; scroll to zoom, scroll sideways to pan. ${CHART_MEASURE_HINT}${editable ? ' Double-click adds a vertical control; drag a control to edit, Shift-drag to hold a grade; drag a tangent grip to raise or lower it.' : ''}`}
              onKeyDown={(event) => {
                if (measurement.key(event)) return
                if (event.target === event.currentTarget) selectWithKeyboard(event, station, analysis.length, onStation)
              }}
              onPointerDown={(event) => {
                event.preventDefault()
                if (event.button !== 0) return
                const chainage = eventValue(event, event.currentTarget, displayedDomain, profileTop, profileBottom)[0]
                if (!rangePick && measurement.start(event, chainage, f)) return
                event.currentTarget.setPointerCapture(event.pointerId)
                editing.deselect()
                if (rangePick) rangeDrag.current = chainage
                else onStation(chainage)
              }}
              onPointerMove={(event) => handleMove(event, displayedDomain)}
              onPointerUp={(event) => {
                if (measurement.end(event)) return
                if (event.currentTarget.hasPointerCapture(event.pointerId))
                  event.currentTarget.releasePointerCapture(event.pointerId)
                editing.end()
                rangeDrag.current = null
                setFixedDomain(null)
              }}
              onPointerCancel={() => {
                measurement.cancel()
                editing.end()
                rangeDrag.current = null
                setFixedDomain(null)
              }}
              onDoubleClick={(event) => {
                if (
                  !onVerticalChange ||
                  event.shiftKey ||
                  rangePick ||
                  terrainOnly ||
                  analysis.length < 1 ||
                  (event.target as Element).getAttribute('data-pvi') === 'true'
                )
                  return
                const [chainage, elevation] = eventValue(
                  event,
                  event.currentTarget,
                  displayedDomain,
                  profileTop,
                  profileBottom,
                )
                const baseline = pviBaseline(
                  sorted,
                  analysis.stations,
                  analysis.length,
                  (end) => `pvi-${Date.now()}-${end}`,
                )
                if (!baseline) return
                if (baseline.some((p) => Math.abs(p.chainage - chainage) < MIN_PVI_GAP_M)) return
                onVerticalChange(
                  [
                    ...baseline,
                    { id: `pvi-${Date.now()}`, chainage, elevation: clamp(elevation, -12000, 12000), curveLength: 0 },
                  ].sort((a, b) => a.chainage - b.chainage),
                )
                onStation(chainage)
              }}
            >
              <defs>
                <clipPath id={`profile-${id}`}>
                  <rect x={f.left} y={f.top} width={f.plotWidth} height={f.plotHeight} />
                </clipPath>
              </defs>
              <Grid
                width={width}
                height={height}
                domain={displayedDomain}
                xLabel="L-Stn (m)"
                yLabel="Elevation (m)"
                stationTicks
                top={profileTop}
                frameBottom={profileBottom}
                hideXAxis={sharedXAxis}
              />
              <g clipPath={`url(#profile-${id})`}>
                {/* A design with no terrain at all is a mode, not a gap: nothing to hatch. */}
                <TerrainGapBands
                  points={hasTerrainGround || fileGround ? knownGround : []}
                  x={f.x}
                  top={f.top}
                  height={f.plotHeight}
                />
                {groundStretches && (
                  <RegionalGroundBands
                    stretches={groundStretches}
                    joins={groundJoins}
                    cellM={regionalCellM}
                    x={f.x}
                    top={f.top}
                    height={f.plotHeight}
                  />
                )}
                <SelectionBand range={selectedRange} frame={f} />
                {!terrainOnly && searchBand && <ProfileSearchBandLayer samples={searchBand} x={f.x} y={f.y} id={id} />}
                {rangePick?.range && (
                  <rect
                    data-testid="road-profile-range-pick"
                    pointerEvents="none"
                    x={f.x(rangePick.range[0])}
                    y={f.top}
                    width={Math.max(2, f.x(rangePick.range[1]) - f.x(rangePick.range[0]))}
                    height={f.plotHeight}
                    fill={ROAD_CHART_COLORS.design}
                    fillOpacity={0.14}
                    stroke={ROAD_CHART_COLORS.design}
                    strokeDasharray="4 3"
                  />
                )}
                {curves
                  .filter((curve) => curve.valid && !dense && f.x(curve.end) - f.x(curve.start) >= 6)
                  .map((curve) => (
                    <g key={curve.pviId} pointerEvents="none">
                      <rect
                        x={f.x(Math.max(0, curve.start))}
                        y={f.top}
                        width={Math.max(0, f.x(Math.min(analysis.length, curve.end)) - f.x(Math.max(0, curve.start)))}
                        height={f.plotHeight}
                        fill={ROAD_CHART_COLORS.mass}
                        opacity={0.035}
                      />
                      {[curve.start, curve.end].map((value) => (
                        <line
                          key={value}
                          x1={f.x(value)}
                          x2={f.x(value)}
                          y1={f.top}
                          y2={height - f.bottom}
                          stroke={ROAD_CHART_COLORS.mass}
                          opacity={0.4}
                          strokeDasharray="2 4"
                        />
                      ))}
                    </g>
                  ))}
                {!terrainOnly && (
                  <ProfileGroundLayers
                    stations={analysis.stations}
                    engineering={analysis.engineering?.stations}
                    x={f.x}
                    y={f.y}
                  />
                )}
                {differencePolygons(knownGround, f.x, f.y).map((p, i) => (
                  <polygon key={i} points={p.points} fill={p.color} opacity={0.23} />
                ))}
                <path
                  d={linePath(points, 'ground', f.x, f.y)}
                  fill="none"
                  stroke={ROAD_CHART_COLORS.ground}
                  strokeWidth={1.7}
                />
                {fileGround && (
                  <path
                    data-testid="road-profile-file-ground"
                    d={linePath(fileGround, 'ground', f.x, f.y)}
                    fill="none"
                    stroke={ROAD_CHART_COLORS.ground}
                    strokeWidth={1.7}
                    strokeDasharray="5 3"
                  >
                    <title>{`Ground from ${alignment.fileGround?.source ?? 'the design file'}, along the centreline`}</title>
                  </path>
                )}
                <path
                  d={linePath(points, 'design', f.x, f.y)}
                  fill="none"
                  stroke={ROAD_CHART_COLORS.design}
                  strokeWidth={2.4}
                />
                <ProfileGradeTrouble
                  tangents={tangents}
                  stations={analysis.stations}
                  frame={annotationFrame}
                  domain={[displayedDomain[0], displayedDomain[1]]}
                />
                {ditches.map((ditch) => (
                  <path
                    key={ditch.side}
                    data-testid={`road-profile-${ditch.side}-ditch`}
                    d={linePath(ditch.points, 'design', f.x, f.y)}
                    fill="none"
                    stroke={ROAD_CHART_COLORS.ditch}
                    strokeWidth={1.3}
                    strokeDasharray={ditch.side === 'left' ? '5 3' : '2 2'}
                    pointerEvents="none"
                  />
                ))}
                {/* Where each ditch starts and stops, so a gap reads as no ditch. A ditch at one station
                    alone has no line to draw: a dot, or it would not show at all. */}
                <g stroke={ROAD_CHART_COLORS.ditch} pointerEvents="none" data-testid="road-profile-ditch-ends">
                  {shownDitches.map((ditch) =>
                    !ditch.pieces.length ? (
                      <circle
                        key={ditch.id}
                        data-ditch-dot={ditch.side}
                        cx={f.x(ditch.start)}
                        cy={f.y(ditch.startLevel)}
                        r={1.3}
                        fill={ROAD_CHART_COLORS.ditch}
                        strokeWidth={0}
                      />
                    ) : f.x(ditch.end) - f.x(ditch.start) >= DITCH_END_MARK_MIN_PX ? (
                      <path
                        key={ditch.id}
                        data-ditch-ends={ditch.side}
                        d={(
                          [
                            [ditch.start, ditch.startLevel],
                            [ditch.end, ditch.endLevel],
                          ] as const
                        )
                          .map(([chainage, level]) => `M${f.x(chainage).toFixed(1)},${(f.y(level) - 3).toFixed(1)} v6`)
                          .join(' ')}
                        fill="none"
                        strokeWidth={1.4}
                      />
                    ) : null,
                  )}
                </g>
                {/* What the lines say on hover, on unseen bands wide enough to point at. Over the drawn lines
                    and under everything that can be pressed; a press here still reaches the chart. */}
                <g data-testid="road-profile-line-tips" fill="none" stroke="transparent" strokeWidth={LINE_HOVER_PX}>
                  {shownDitches.map((ditch) => (
                    <path
                      key={ditch.id}
                      d={ditch.points
                        .map((p, i) => `${i ? 'L' : 'M'}${f.x(p.x).toFixed(2)},${f.y(p.design).toFixed(2)}`)
                        // A dot's band: a line of no length is not there to point at.
                        .concat(ditch.pieces.length ? [] : ['h0.01'])
                        .join(' ')}
                      strokeLinecap={ditch.pieces.length ? undefined : 'round'}
                      pointerEvents="stroke"
                      data-line-tip={`ditch-${ditch.id}`}
                    >
                      <title>{`${ditchTipTexts.get(ditch.id)}\n${DITCH_GAP_NOTE}`}</title>
                    </path>
                  ))}
                  {gradeSpans
                    .filter((span) => span.end >= displayedDomain[0] && span.start <= displayedDomain[1])
                    .map((span) => {
                      const flagged = tangents.find((t) => t.id === span.id && t.verdict !== 'ok')
                      return (
                        <path
                          key={span.id}
                          d={linePath(pointsWithin(points, span.start, span.end), gradeLine, f.x, f.y)}
                          pointerEvents="stroke"
                          data-line-tip={span.id}
                        >
                          <title>{flagged ? `${flagged.message} ${span.detail}` : span.detail}</title>
                        </path>
                      )
                    })}
                </g>
                {crossingGroups.map((group) => {
                  const [crossing] = group
                  const inspect = () => {
                    if (crossing.kind === 'stream' && onInspectCrossing) onInspectCrossing(crossing)
                    else onStation(crossing.chainage)
                  }
                  const x = f.x(crossing.chainage)
                  const names =
                    group.length === 1
                      ? `${crossing.name} at ${formatRoadStation(crossing.chainage)}`
                      : `${group.length} crossings, ${formatRoadStation(crossing.chainage)} to ${formatRoadStation(group[group.length - 1].chainage)}: ${group
                          .slice(0, 8)
                          .map((c) => `${c.name} at ${formatRoadStation(c.chainage)}`)
                          .join('; ')}${group.length > 8 ? `; and ${group.length - 8} more` : ''}`
                  return (
                    <g
                      key={crossing.id}
                      role="button"
                      tabIndex={0}
                      aria-label={
                        group.length === 1
                          ? `Inspect ${crossing.name} crossing at ${formatRoadStation(crossing.chainage)}`
                          : `Inspect ${group.length} crossings from ${formatRoadStation(crossing.chainage)}`
                      }
                      data-crossing-count={group.length}
                      className="cursor-pointer"
                      onPointerDown={(event) => {
                        event.stopPropagation()
                        inspect()
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          event.stopPropagation()
                          inspect()
                        }
                      }}
                    >
                      <rect x={x - 5} y={f.top} width={10} height={f.plotHeight} fill="transparent" />
                      <line
                        x1={x}
                        x2={x}
                        y1={f.top}
                        y2={height - f.bottom}
                        stroke={group.some((c) => c.kind === 'stream') ? ROAD_CHART_COLORS.fill : ROAD_CHART_COLORS.cut}
                        strokeWidth={group.length > 1 ? 1.8 : 1}
                        strokeDasharray="3 3"
                        opacity={0.6}
                      />
                      <title>{names}</title>
                    </g>
                  )
                })}
                {!terrainOnly &&
                  analysis.engineering?.culverts.map((culvert) => {
                    const tag = culvertTags.get(culvert.id)
                    if (!tag) return null
                    const { x, y, markerY, mark } = tag
                    const placedTag = placedLabels.get(`culvert-${culvert.id}`)
                    const selected = selectedCulvertId === culvert.id
                    const colour = culvert.warnings.length ? ROAD_CHART_COLORS.selected : ROAD_CHART_COLORS.fill
                    const outline = selected ? ROAD_CHART_COLORS.selected : colour
                    // Drawn to the profile's own scales: the opening sits on its invert at the centreline.
                    const opening = mark?.opening
                    return (
                      <g
                        key={culvert.id}
                        className="cursor-pointer"
                        tabIndex={0}
                        role="button"
                        aria-pressed={selected}
                        aria-label={`Inspect structure ${culvert.name} at ${formatRoadStation(culvert.chainage)}`}
                        onPointerDown={(event) => {
                          event.stopPropagation()
                          onSelectCulvert?.(culvert.id)
                          onStation(culvert.chainage)
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            event.stopPropagation()
                            onSelectCulvert?.(culvert.id)
                            onStation(culvert.chainage)
                          }
                        }}
                      >
                        {opening && (
                          <g data-culvert-opening={opening.toScale ? 'to-scale' : 'least-size'}>
                            {mark.shape === 'box' ? (
                              <rect
                                x={opening.x - opening.width / 2}
                                y={opening.invertY - opening.height}
                                width={opening.width}
                                height={opening.height}
                                fill={colour}
                                fillOpacity={0.18}
                                stroke={outline}
                                strokeWidth={selected ? 2 : 1.2}
                                strokeDasharray={opening.toScale ? undefined : '2 1.5'}
                              />
                            ) : (
                              <ellipse
                                cx={opening.x}
                                cy={opening.invertY - opening.height / 2}
                                rx={opening.width / 2}
                                ry={opening.height / 2}
                                fill={colour}
                                fillOpacity={0.18}
                                stroke={outline}
                                strokeWidth={selected ? 2 : 1.2}
                                strokeDasharray={opening.toScale ? undefined : '2 1.5'}
                              />
                            )}
                            {/* The invert, at its true level whatever size the opening is drawn. */}
                            <line
                              x1={opening.x - opening.width / 2 - 3}
                              x2={opening.x + opening.width / 2 + 3}
                              y1={opening.invertY}
                              y2={opening.invertY}
                              stroke={outline}
                              strokeWidth={1.4}
                            />
                            {mark.cover && Math.abs(mark.cover.gradeY - mark.cover.crownY) > 2 && (
                              <g stroke={outline} strokeWidth={1}>
                                <line
                                  x1={mark.cover.x + opening.width / 2 + 4}
                                  x2={mark.cover.x + opening.width / 2 + 4}
                                  y1={mark.cover.crownY}
                                  y2={mark.cover.gradeY}
                                />
                                {[mark.cover.crownY, mark.cover.gradeY].map((tickY) => (
                                  <line
                                    key={tickY}
                                    x1={mark.cover!.x + opening.width / 2 + 1}
                                    x2={mark.cover!.x + opening.width / 2 + 7}
                                    y1={tickY}
                                    y2={tickY}
                                  />
                                ))}
                              </g>
                            )}
                          </g>
                        )}
                        <line
                          x1={x}
                          x2={x}
                          y1={markerY > y ? markerY : markerY + 10}
                          y2={y}
                          stroke={outline}
                          strokeWidth={0.8}
                          opacity={0.6}
                        />
                        <path
                          d={`M${x - 6},${markerY} L${x + 6},${markerY} L${x},${markerY + 10} Z`}
                          fill={colour}
                          stroke={selected ? ROAD_CHART_COLORS.selected : 'hsl(var(--background))'}
                          strokeWidth={selected ? 3 : 1}
                        />
                        {placedTag?.kind === 'culvert' && (
                          <text
                            x={placedTag.x}
                            y={placedTag.y}
                            textAnchor={placedTag.anchor}
                            fontSize="9"
                            fill={selected ? ROAD_CHART_COLORS.selected : ROAD_CHART_COLORS.fill}
                            stroke="hsl(var(--background))"
                            strokeWidth={3}
                            paintOrder="stroke"
                          >
                            {placedTag.text}
                          </text>
                        )}
                        <title>
                          {culvert.name} · {formatRoadStation(culvert.chainage)} ·{' '}
                          {mark?.invertM != null
                            ? `invert ${fixedText(mark.invertM, 2)} m at the centreline · cover to grade ${mark.centreCoverM === null ? 'unknown' : `${fixedText(mark.centreCoverM, 2)} m`} there · `
                            : 'inverts not entered, so the opening is not drawn · '}
                          least cover {culvert.coverM === null ? 'unknown' : `${fixedText(culvert.coverM, 2)} m`}.
                          {opening && !opening.toScale ? ' Opening drawn at the least legible size, not to scale.' : ''}{' '}
                          {culvert.warnings.join(' ')}
                        </title>
                      </g>
                    )
                  })}
                <line
                  x1={f.x(station)}
                  x2={f.x(station)}
                  y1={f.top}
                  y2={height - f.bottom}
                  stroke={ROAD_CHART_COLORS.selected}
                  strokeWidth={1.4}
                />
                <text
                  x={f.x(station) + (f.x(station) > width - f.right - 70 ? -4 : 4)}
                  y={f.top + 10}
                  textAnchor={f.x(station) > width - f.right - 70 ? 'end' : 'start'}
                  fontSize="9.5"
                  fontWeight={600}
                  fill={ROAD_CHART_COLORS.selected}
                  stroke="hsl(var(--background))"
                  strokeWidth={3}
                  paintOrder="stroke"
                  pointerEvents="none"
                  data-testid="road-profile-cursor-label"
                >
                  {stationText}
                </text>
                {active && finite(terrainOnly ? active.groundElevation : active.designElevation) && (
                  <circle
                    cx={f.x(active.chainage)}
                    cy={f.y((terrainOnly ? active.groundElevation : active.designElevation)!)}
                    r={4}
                    fill={ROAD_CHART_COLORS.selected}
                  />
                )}
                {gradeSpans.map((span) => {
                  const label = placedLabels.get(span.id)
                  if (label?.kind !== 'grade') return null
                  return (
                    <text
                      key={span.id}
                      x={label.x}
                      y={label.y}
                      transform={`rotate(${label.angle.toFixed(1)} ${label.x.toFixed(1)} ${label.y.toFixed(1)})`}
                      fontSize="9"
                      fill={troubleIds.has(span.id) ? GRADE_TROUBLE_COLOR : 'hsl(var(--foreground))'}
                      fontWeight={troubleIds.has(span.id) ? 700 : undefined}
                      stroke="hsl(var(--background))"
                      strokeWidth={3}
                      paintOrder="stroke"
                      textAnchor="middle"
                      pointerEvents="none"
                      data-grade-label
                      data-grade-trouble={troubleIds.has(span.id) || undefined}
                    >
                      {label.text}
                    </text>
                  )
                })}
                {[...placedLabels].map(([id, label]) =>
                  label.kind === 'ditch' ? (
                    <text
                      key={id}
                      x={label.x}
                      y={label.y}
                      transform={
                        label.angle
                          ? `rotate(${label.angle.toFixed(1)} ${label.x.toFixed(1)} ${label.y.toFixed(1)})`
                          : undefined
                      }
                      textAnchor={label.anchor}
                      fontSize={DITCH_FONT_PX}
                      fill={ROAD_CHART_COLORS.ditch}
                      stroke="hsl(var(--background))"
                      strokeWidth={2.5}
                      paintOrder="stroke"
                      pointerEvents="none"
                      data-ditch-label={id}
                    >
                      {label.text}
                    </text>
                  ) : null,
                )}
                <ProfileCurvePoints
                  points={curvePointList}
                  frame={annotationFrame}
                  domain={[displayedDomain[0], displayedDomain[1]]}
                  onStation={onStation}
                  plan={marks}
                  obstacles={vcLabelBoxes}
                />
                {callouts.map(({ p, label, textX }) => {
                  const x = f.x(p.chainage),
                    bottom = height - f.bottom
                  return (
                    <g key={`callout-${p.id}`} pointerEvents="none" data-pvi-callout>
                      <line
                        x1={x}
                        x2={x}
                        y1={clamp(f.y(p.elevation), f.top, bottom)}
                        y2={bottom}
                        stroke={ROAD_CHART_COLORS.design}
                        strokeWidth={0.8}
                        opacity={0.55}
                      />
                      {label && (
                        <text
                          x={textX}
                          y={bottom - 4}
                          transform={`rotate(-90 ${textX.toFixed(1)} ${(bottom - 4).toFixed(1)})`}
                          fontSize={CALLOUT_FONT_PX}
                          fill={ROAD_CHART_COLORS.design}
                          stroke="hsl(var(--background))"
                          strokeWidth={2.5}
                          paintOrder="stroke"
                        >
                          {label}
                        </text>
                      )}
                    </g>
                  )
                })}
              </g>
              {!terrainOnly &&
                (alignment.verticalControls ?? [])
                  .filter((c) => c.chainage >= displayedDomain[0] && c.chainage <= displayedDomain[1])
                  .map((c) => {
                    const x = f.x(c.chainage)
                    const failed = (analysis.verticalChecks ?? []).some(
                      (check) => check.kind.startsWith('control') && Math.abs(check.chainage - c.chainage) < 0.01,
                    )
                    const color = failed ? ROAD_CHART_COLORS.selected : '#15803d'
                    const level = nearestOf(analysis.stations, c.chainage)?.designElevation
                    const gradeY = c.elevation ?? level
                    return (
                      <g key={`control-${c.id}`} data-vertical-control={failed ? 'fail' : 'pass'}>
                        {c.elevation !== null && c.bound === 'minimum' && (
                          // A floor: a bar at the minimum with a short arrow up, since the line may run anywhere above it.
                          <g data-vertical-minimum="">
                            <line
                              x1={x - 7}
                              x2={x + 7}
                              y1={f.y(c.elevation)}
                              y2={f.y(c.elevation)}
                              stroke={color}
                              strokeWidth={3}
                              strokeLinecap="round"
                            />
                            <path
                              d={`M${x},${f.y(c.elevation)} V${f.y(c.elevation) - 14} M${x - 4},${f.y(c.elevation) - 10} L${x},${f.y(c.elevation) - 14} L${x + 4},${f.y(c.elevation) - 10}`}
                              fill="none"
                              stroke={color}
                              strokeWidth={2}
                              strokeLinecap="round"
                              opacity={0.8}
                            />
                          </g>
                        )}
                        {c.elevation !== null && c.bound !== 'minimum' && (
                          <>
                            <line
                              x1={x}
                              x2={x}
                              y1={f.y(c.elevation + c.toleranceAboveM)}
                              y2={f.y(c.elevation - c.toleranceBelowM)}
                              stroke={color}
                              strokeWidth={3}
                              strokeLinecap="round"
                              opacity={0.75}
                            />
                            <rect
                              x={x - 4}
                              y={f.y(c.elevation) - 4}
                              width={8}
                              height={8}
                              fill="hsl(var(--background))"
                              stroke={color}
                              strokeWidth={2}
                            />
                          </>
                        )}
                        {c.gradePercent !== null && finite(gradeY) && (
                          <line
                            x1={f.x(c.chainage - 12)}
                            x2={f.x(c.chainage + 12)}
                            y1={f.y(gradeY - (c.gradePercent * 12) / 100)}
                            y2={f.y(gradeY + (c.gradePercent * 12) / 100)}
                            stroke={color}
                            strokeWidth={2}
                            strokeDasharray="3 2"
                          />
                        )}
                        <title>
                          {c.bound === 'minimum' ? 'Minimum elevation' : 'Control'} {formatRoadStation(c.chainage)}
                          {c.crossing ? ` · ${c.crossing.name}` : ''}
                          {c.elevation !== null && c.bound === 'minimum'
                            ? ` · at least ${format(c.elevation, 2)} m`
                            : c.elevation !== null
                              ? ` · Z ${format(c.elevation, 2)} (+${format(c.toleranceAboveM, 2)}/−${format(c.toleranceBelowM, 2)} m)`
                              : ''}
                          {c.gradePercent !== null
                            ? ` · grade ${format(c.gradePercent)} ±${format(c.gradeTolerancePercent)}%`
                            : ''}
                          {failed ? ' · not met' : ' · met'}
                        </title>
                      </g>
                    )
                  })}
              {editing.layers(f, height, f.bottom, displayedDomain, junctionLabels)}
              {sorted
                .map((p, index) => ({ p, index }))
                .filter(
                  ({ p }) =>
                    shownPviIds.has(p.id) &&
                    p.chainage >= displayedDomain[0] &&
                    p.chainage <= displayedDomain[1] &&
                    p.elevation >= displayedDomain[2] &&
                    p.elevation <= displayedDomain[3],
                )
                .map(({ p, index }) => (
                  <g key={p.id}>
                    {curves
                      .filter((curve) => curve.pviId === p.id && labelledCurves.has(curve.pviId))
                      .map((curve) => (
                        <text
                          key={curve.pviId}
                          x={f.x(p.chainage)}
                          y={Math.max(f.top + 10, f.y(p.elevation) - 13)}
                          textAnchor="middle"
                          fontSize="9"
                          fill={
                            curve.valid && !failingCurve(curve.chainage)
                              ? ROAD_CHART_COLORS.mass
                              : ROAD_CHART_COLORS.selected
                          }
                          stroke="hsl(var(--background))"
                          strokeWidth={3}
                          paintOrder="stroke"
                          pointerEvents="none"
                        >
                          {curve.valid ? 'VC' : 'Unfitted VC'} {format(curve.length, 0)}
                          {curve.k === null ? '' : ` K=${format(curve.k)}`}
                        </text>
                      ))}
                    <circle
                      data-pvi="true"
                      cx={f.x(p.chainage)}
                      cy={f.y(p.elevation)}
                      r={handleRadius}
                      fill={editing.selectedId === p.id ? ROAD_CHART_COLORS.design : 'hsl(var(--background))'}
                      stroke={ROAD_CHART_COLORS.design}
                      strokeWidth={2}
                      aria-keyshortcuts={editable ? 'Delete Backspace Alt+ArrowLeft Alt+ArrowRight' : undefined}
                      className={editable ? 'cursor-ns-resize outline-none focus-visible:stroke-[4]' : undefined}
                      tabIndex={editable ? 0 : undefined}
                      role={editable ? 'slider' : undefined}
                      aria-label={`PVI ${index + 1} elevation`}
                      aria-valuemin={-12000}
                      aria-valuemax={12000}
                      aria-valuenow={p.elevation}
                      aria-valuetext={`${format(p.elevation, 2)} metres at station ${formatRoadStation(p.chainage)}`}
                      onPointerDown={(event) => {
                        if (!editable) return
                        event.stopPropagation()
                        editing.startPvi(event, p.id, displayedDomain)
                        event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId)
                      }}
                      onBlur={() => {
                        if (!editing.dragging) editing.deselect()
                      }}
                      onKeyDown={(event) => {
                        if (!editable || editing.pviKeyDown(event, p.id)) return
                        const step = event.shiftKey ? 1 : 0.1
                        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
                          event.preventDefault()
                          event.stopPropagation()
                          edit(
                            p.id,
                            p.chainage + (event.key === 'ArrowLeft' ? -5 : event.key === 'ArrowRight' ? 5 : 0),
                            p.elevation + (event.key === 'ArrowUp' ? step : event.key === 'ArrowDown' ? -step : 0),
                          )
                        }
                      }}
                    >
                      <title>
                        PVI {index + 1}: {formatRoadStation(p.chainage)} / {format(p.elevation, 2)} m.
                        {editable
                          ? ' Drag or use arrow keys; Shift-drag (Alt+arrows) holds a grade; Delete removes it.'
                          : ' Preview only.'}
                      </title>
                    </circle>
                  </g>
                ))}
              {!rangePick && <ChartMeasurementBand measurement={measurement} frame={f} />}
              {dragReadout && (
                <PviDragReadoutBox
                  readout={dragReadout}
                  tangents={tangents}
                  stations={analysis.stations}
                  frame={annotationFrame}
                />
              )}
              {!hasTerrainGround && (
                <text
                  x={f.left + 8}
                  y={f.top + 24}
                  fill="hsl(var(--muted-foreground))"
                  fontSize="10.5"
                  data-testid="road-profile-design-only"
                >
                  {emptyNote ??
                    (fileGround
                      ? 'Ground from the design file, along the centreline · no terrain loaded'
                      : 'Design only · no terrain under this road')}
                </text>
              )}
              {editing.cursor(f, width)}
            </svg>
            {toolbar(actualExaggeration, width, f, folded)}
            {editing.html(f)}
          </>
        )
      }}
    </ChartSlot>
  )
}

/** Walls, barriers and sub-cuts on the section (`sectionStructures.ts`). */
const STRUCTURE_COLORS: Record<StationStructure['kind'], string> = {
  'cut-wall': '#64748b',
  'fill-wall': '#475569',
  barrier: '#dc2626',
  'sub-cut': '#7c3aed',
  'wall-backfill': '#a16207',
}
const STRUCTURE_NAMES: Record<StationStructure['kind'], string> = {
  'cut-wall': 'Cut wall',
  'fill-wall': 'Fill wall',
  barrier: 'Barrier',
  'sub-cut': 'Sub-cut',
  'wall-backfill': 'Wall backfill',
}
const formatMetres = (m: number) => `${Number(m.toFixed(2))} m`

export function CrossSectionChart({
  station,
  onShift: shiftAlignment,
  onVerticalShift,
  alignment,
  analysis,
  terrainOnly = false,
  selectedCulvertId,
  onSelectCulvert,
  holdScale = false,
  roadScale = false,
  pinnedStation,
  showSideSlopes = false,
  grid,
}: {
  station: RoadStation | undefined
  onShift?: (meters: number) => void
  onVerticalShift?: (metres: number) => void
  alignment?: Alignment
  analysis?: RoadAnalysis
  terrainOnly?: boolean
  selectedCulvertId?: string
  onSelectCulvert?: (id: string) => void
  /** Keep the frame's spans from when this turned on, following the formation (`sectionFrame.ts`). */
  holdScale?: boolean
  /** One frame for every station of `analysis`, following the formation (`roadSectionFrame`). */
  roadScale?: boolean
  /** One station's section drawn faintly behind this one, at this one's formation level. */
  pinnedStation?: RoadStation
  /** Draw each side's fitted ground side slope (`sectionSideSlope.ts`) with its percentage. */
  showSideSlopes?: boolean
  /** The project's grid, for the centreline's easting and northing in the readout. */
  grid?: { toGrid: (coordinate: Coordinate) => [number, number]; epsg: number }
}) {
  const id = useId().replace(/:/g, '')
  const drag = useRef<number | null>(null)
  const measurement = useChartMeasurement(`${alignment?.id}:${station?.chainage}:${terrainOnly}`)
  const [shiftPreview, setShiftPreview] = useState(0)
  const [hoverOffset, setHoverOffset] = useState<number | null>(null)
  const onShift = terrainOnly ? undefined : shiftAlignment
  const engineering =
    !terrainOnly && station
      ? analysis?.engineering?.stations.find((s) => Math.abs(s.chainage - station.chainage) < 0.001)
      : undefined
  // A station typed between calculation stations has no engineering record; it still takes the
  // template assigned at its own chainage.
  const template =
    engineering?.template.template ??
    (alignment && station && !terrainOnly ? templateAt(alignment, station.chainage).template : alignment?.template)
  // The courses above the subgrade: an explicit stack, or the template's single surfacing depth
  // per side, so the surfacing that is measured and priced is also drawn.
  const courses: SectionLayer[] =
    terrainOnly || !template
      ? []
      : (template.layers ??
        (['left', 'right'] as const).flatMap((side) => {
          const depthM = template[`${side}SurfaceDepth`] ?? template.surfaceDepth
          return depthM > 0 ? [{ id: `surfacing-${side}`, name: 'Surfacing', side, depthM }] : []
        }))
  const courseStackM = Math.max(
    0,
    ...(['left', 'right'] as const).map((side) =>
      courses.filter((l) => l.side === side || l.side === 'both').reduce((sum, l) => sum + l.depthM, 0),
    ),
  )
  const culverts =
    !terrainOnly && station
      ? (analysis?.engineering?.culverts.filter((c) => Math.abs(c.chainage - station.chainage) < 0.001) ?? [])
      : []
  const pipeSections = culverts.map((c) => {
    const length = c.profile[c.profile.length - 1]?.distanceM ?? 0
    const cos = Math.cos(((c.bearing - (station?.bearing ?? 0) - 90) * Math.PI) / 180)
    return {
      culvert: c,
      points: c.profile.map((p) => ({
        x: (p.distanceM - length / 2) * cos,
        ground: p.invertElevation,
        design: p.crownElevation,
      })),
    }
  })
  const points =
    station?.section.map((p) => ({ x: p.offset, ground: p.ground, design: terrainOnly ? null : p.design })) ?? []
  const preparedPoints =
    station?.section.map((p) => ({
      x: p.offset,
      ground: p.preparedGround === undefined ? p.ground : p.preparedGround,
      design: terrainOnly ? null : p.design,
    })) ?? []
  const hasPreparation = !terrainOnly && station?.section.some((p) => p.preparedGround !== undefined)
  // Top of rock and the blasting level, drawn where a rock horizon is entered (`rockExcavation.ts`).
  const rockPoints = terrainOnly
    ? []
    : (station?.section
        .filter((p) => p.rockTop !== undefined || p.blastLevel !== undefined)
        .map((p) => ({ x: p.offset, ground: p.rockTop ?? null, design: p.blastLevel ?? null })) ?? [])
  const hasRockTop = rockPoints.some((p) => finite(p.ground))
  const hasBlastLevel = rockPoints.some((p) => finite(p.design))
  const codePoints = !terrainOnly && station && template ? sectionCodePoints(station, template) : []
  const hoverSample = hoverOffset === null || !station ? null : sectionSampleAt(station, hoverOffset)
  const hovered = hoverSample
    ? { x: hoverSample.offset, ground: hoverSample.ground, design: terrainOnly ? null : hoverSample.design }
    : null
  const hoverGround = hoverSample?.preparedGround === undefined ? hovered?.ground : hoverSample.preparedGround
  const hoveredDepth = finite(hoverGround) && finite(hovered?.design) ? hoverGround - hovered.design : null
  const hoveredCode = terrainOnly
    ? 'ground transect'
    : station && template && hovered
      ? classifySectionOffset(station, template, hovered.x)
      : 'unknown-design'
  // Section codes read as words: `left-ditch-bottom` → `left ditch bottom`.
  const hoveredPlace =
    hoveredCode === 'outside-designed-section'
      ? 'outside the road'
      : hoveredCode === 'unknown-design'
        ? 'no design here'
        : hoveredCode.replace(/-/g, ' ')
  const designFloor = Math.min(Infinity, ...points.flatMap((p) => (finite(p.design) ? [p.design] : [])))
  const [low, high] = extent([
    ...points.flatMap((p) => [p.ground, p.design]),
    ...preparedPoints.map((p) => p.ground),
    ...points.flatMap((p) => (finite(p.design) ? [p.design + courseStackM] : [])),
    // Walls, barriers and sub-cuts stay in the frame.
    ...(terrainOnly ? [] : (station?.structures ?? []).flatMap((x) => x.outline.map(([, z]) => z))),
    ...pipeSections.flatMap((pipe) => pipe.points.flatMap((p) => [p.ground, p.design])),
    // The blasting level, and the top of rock where it is within 3 m below the lowest design point.
    ...rockPoints.map((p) => p.design),
    ...rockPoints.map((p) => p.ground).filter((z) => finite(z) && z >= designFloor - 3),
  ])
  const halfWidth = Math.max(
    15,
    ...points.map((p) => Math.abs(p.x)),
    ...pipeSections.flatMap((pipe) => pipe.points.map((p) => Math.abs(p.x))),
  )
  const autoDomain: Domain = [-halfWidth, halfWidth, low, high]
  // Hold scale: the spans shown when it was turned on, placed on each station's formation.
  const [held, setHeld] = useState<HeldSectionFrame | null>(null)
  if (holdScale && !held && station) {
    const frame = holdSectionFrame(autoDomain, station)
    if (frame) setHeld(frame)
  } else if (!holdScale && held) setHeld(null)
  // Whole-road scale: one frame that fits every station of the road, placed on each formation.
  const roadStations = roadScale ? analysis?.stations : undefined
  const roadFrame = useMemo(
    () => (roadStations ? roadSectionFrame(roadStations, { terrainOnly, courseStackM }) : null),
    [roadStations, terrainOnly, courseStackM],
  )
  const frame = roadScale ? roadFrame : holdScale ? held : null
  const framed = frame && heldSectionDomain(frame, station)
  const domain: Domain = framed || autoDomain
  const clipped = !!framed && sectionExceedsFrame(points, domain)
  const pinned = pinnedStation && station ? pinnedSectionOutline(pinnedStation, station, terrainOnly) : null
  // Ground side slope each side of the centreline, and the template batters it is screened against.
  const sideSlopes = station ? sectionSideSlopes(station.section) : null
  const slopeSides = (['left', 'right'] as const).flatMap((s) => {
    const line = sideSlopes?.[s]
    if (!line) return []
    const checks =
      terrainOnly || !template
        ? []
        : sideSlopeChecks(
            line.percent,
            { cutHV: sideValue(template, s, 'CutSlope'), fillHV: sideValue(template, s, 'FillSlope') },
            FULL_BENCH_SIDESLOPE_PERCENT,
          )
    const where = s === 'left' ? 'Left' : 'Right'
    const title = `${where} ground side slope ${signedPercent(line.percent)} (${line.percent >= 0 ? 'rising' : 'falling'} away from the road), fitted over ${format(line.spanM)} m out from the centreline${checks.length ? `. It ${checks.map((c) => SIDE_SLOPE_CHECK_TEXT[c]).join('; it ')}.` : '.'}`
    return [{ side: s, line, checks, title }]
  })
  const across = sideSlopes?.across
  const side = (left: number | undefined, right: number | undefined, digits = 1) =>
    `${fixed(left, digits)} / ${fixed(right, digits)}`
  const centreDepth =
    finite(station?.groundElevation) && finite(station?.designElevation)
      ? station.groundElevation - station.designElevation
      : null
  const preparedCentre = station ? sectionSampleAt(station, 0).preparedGround : undefined
  const preparedDepth =
    finite(preparedCentre) && finite(station?.designElevation) ? preparedCentre - station.designElevation : null
  const incompleteLabel =
    station && !terrainOnly && !station.complete
      ? `Incomplete section: ${station.incompleteReasons?.join('; ') || 'terrain coverage or daylight limit'}`
      : null
  function sideSlopeReadout(): ReadoutItem {
    const value = (s: 'left' | 'right') => {
      const line = sideSlopes?.[s]
      return line ? signedPercent(line.percent) : '—'
    }
    return {
      label: 'Side sl L/R',
      value: `${value('left')} / ${value('right')}`,
      title: `Ground side slope each side: a least-squares line from the centreline out to ${SIDE_SLOPE_REACH_M} m, stopping at a terrain gap. Positive rises away from the road (uphill side), negative falls away (downhill side); — means less than 5 m of known ground.${
        slopeSides.some((s) => s.checks.length)
          ? ' ' +
            slopeSides
              .filter((s) => s.checks.length)
              .map((s) => s.title)
              .join(' ')
          : ''
      }`,
      tone: slopeSides.some((s) => s.checks.length) ? 'warning' : 'default',
    }
  }
  function sidehillReadout(): ReadoutItem {
    return {
      label: 'Sidehill',
      value: !across
        ? '—'
        : across.uphill
          ? `${Math.abs(across.percent).toFixed(0)}% up ${across.uphill === 'left' ? 'L' : 'R'}`
          : 'level',
      title: `Ground cross slope across the road: one least-squares line over both sides out to ${SIDE_SLOPE_REACH_M} m, with the uphill side. This is the representative side slope a road appraisal asks for, read at this station only.`,
    }
  }
  // Section status block, in the abbreviations of a road-design section window.
  const sectionReadout: Array<ReadoutItem | null | undefined> = !station
    ? []
    : terrainOnly
      ? [
          { label: 'L-Stn', value: formatRoadStation(station.chainage), title: 'Selected station along the line' },
          { label: 'Grd Z', value: `${fixed(station.groundElevation, 2)} m`, title: 'Ground elevation at the line' },
          sideSlopeReadout(),
          sidehillReadout(),
          {
            label: 'View',
            value: 'up-station',
            title: 'Looking toward increasing chainage; left offsets are negative',
          },
        ]
      : [
          { label: 'L-Stn', value: formatRoadStation(station.chainage), title: 'Selected station' },
          {
            label: 'Cut Dp',
            value: `${fixed(centreDepth, 2)} m`,
            title:
              'Original ground minus formation at the centreline; negative is fill. This is not the maximum cut or fill across the section.',
          },
          ...(hasPreparation
            ? [
                {
                  label: 'Prep Dp',
                  value: `${fixed(preparedDepth, 2)} m`,
                  title:
                    'Prepared ground minus formation at the centreline; negative is replacement or embankment fill',
                },
              ]
            : []),
          {
            label: 'Grade',
            value: `${fixed(station.gradePercent)}%`,
            title:
              alignment && !alignment.vertical.length
                ? 'Sampled ground grade; no vertical design has been set'
                : 'Design grade at this station',
          },
          (() => {
            // RoadEng's Grd.Lst / Grd.Nxt: the design grade from the previous and to the next calculated station.
            const i = analysis?.stations.findIndex((s) => Math.abs(s.chainage - station.chainage) < 0.001) ?? -1
            if (!analysis || i < 0 || !alignment?.vertical.length) return null
            const grade = (a?: RoadStation, b?: RoadStation) =>
              a && b && a.designElevation != null && b.designElevation != null && b.chainage > a.chainage
                ? (100 * (b.designElevation - a.designElevation)) / (b.chainage - a.chainage)
                : undefined
            return {
              label: 'Grd Lst/Nxt',
              value: `${side(grade(analysis.stations[i - 1], station), grade(station, analysis.stations[i + 1]), 2)}%`,
              title: 'Design grade from the previous calculated station / to the next one',
            }
          })(),
          {
            label: 'Grd Z',
            value: fixed(station.groundElevation, 2),
            title: 'Ground elevation at the centreline (m)',
          },
          {
            label: 'Fmn Z',
            value: fixed(station.designElevation, 2),
            title:
              alignment && !alignment.vertical.length
                ? 'Formation follows sampled ground; no vertical design has been set (m)'
                : 'Formation (subgrade) elevation at the centreline (m)',
          },
          sideSlopeReadout(),
          sidehillReadout(),
          {
            label: 'Width L/R',
            value: side(station.leftWidth, station.rightWidth),
            title: 'Formation half-widths left / right (m)',
          },
          template && {
            label: 'Xfall L/R',
            value: `${side(template.leftCrossfallPercent ?? template.crossfallPercent, template.rightCrossfallPercent ?? template.crossfallPercent)}%`,
            title: 'Crossfall left / right; positive falls away from the centreline',
          },
          template && {
            label: 'Tmpl cut H:V',
            value: groundSide(
              template,
              'cut',
              side(template.leftCutSlope ?? template.cutSlope, template.rightCutSlope ?? template.cutSlope, 2),
            ),
            title:
              'Template cut batter H:V, left / right; "ground" takes each horizon\'s material batter (RoadEng\'s AUTO). Entered materials and components can change actual section slopes.',
          },
          template && {
            label: 'Tmpl fill H:V',
            value: groundSide(
              template,
              'fill',
              side(template.leftFillSlope ?? template.fillSlope, template.rightFillSlope ?? template.fillSlope, 2),
            ),
            title:
              'Template fill batter H:V, left / right; "ground" takes the fill material\'s batter (RoadEng\'s AUTO). Entered materials and components can change actual section slopes.',
          },
          {
            label: 'Dayl L/R',
            value: side(
              station.leftDaylightM == null ? undefined : Math.abs(station.leftDaylightM),
              station.rightDaylightM ?? undefined,
            ),
            title: station.complete
              ? 'Daylight offsets left / right of the centreline (m)'
              : `Daylight offsets left / right (m); — means unresolved. ${incompleteLabel}`,
            tone: station.complete ? ('default' as const) : ('warning' as const),
          },
          grid &&
            (() => {
              const [x, y] = grid.toGrid(station.coordinate)
              return {
                label: 'CL E/N',
                value: `${fixed(x, 1)} / ${fixed(y, 1)}`,
                title: `Centreline easting / northing (m), EPSG:${grid.epsg}`,
              }
            })(),
          { label: 'Cut A', value: `${fixed(station.cutAreaM2)} m²`, title: 'Cut area of this section' },
          { label: 'Fill A', value: `${fixed(station.fillAreaM2)} m²`, title: 'Fill area of this section' },
          engineering && {
            label: 'Tmpl L/R',
            value: `${engineering.template.leftName} / ${engineering.template.rightName}`,
            title: 'Template applied to each side',
          },
        ]
  return (
    <ChartSlot
      measurement={
        station
          ? {
              reading: measurement,
              formatEndpoint: (value) => `${fixed(value)} m`,
              slopes: (start, end) => [
                { label: 'Avg ground slope', percent: averageSlopePercent(points, 'ground', start, end) },
                ...(!terrainOnly
                  ? [{ label: 'Avg formation slope', percent: averageSlopePercent(points, 'design', start, end) }]
                  : []),
              ],
            }
          : undefined
      }
      notice={
        incompleteLabel && (
          // An amber triangle among the header's chart controls; the reason is behind it on hover.
          <span
            role="status"
            data-testid="road-section-incomplete"
            className="inline-flex size-8 items-center justify-center"
          >
            <span className="sr-only">{incompleteLabel}. It is left out of quantities.</span>
            <InfoTip tone="warning" label="Incomplete section">
              <span className="block font-medium">Incomplete section</span>
              <span className="mt-1 block">
                {station?.incompleteReasons?.join('; ') || 'Terrain coverage or daylight limit'}.
              </span>
              <span className="mt-1 block text-muted-foreground">It is left out of quantities.</span>
            </InfoTip>
          </span>
        )
      }
      footer={
        <>
          <AnalysisFigureButton
            build={() =>
              plots.lines('Road section', 'Offset (m)', 'Elevation (m)', [
                { name: 'Ground', points: points.map((p) => [p.x, p.ground]) },
                ...(!terrainOnly ? [{ name: 'Formation', points: points.map((p) => [p.x, p.design] as const) }] : []),
              ])
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <Legend
              items={
                terrainOnly
                  ? [{ label: 'Ground', color: ROAD_CHART_COLORS.ground }]
                  : [
                      { label: 'Ground', color: ROAD_CHART_COLORS.ground },
                      { label: 'Template', color: ROAD_CHART_COLORS.design },
                      ...(courses.length ? [{ label: 'Surfacing', color: '#d6a84b' }] : []),
                      ...[...new Set(station?.structures?.map((x) => x.kind) ?? [])].map((kind) => ({
                        label: STRUCTURE_NAMES[kind],
                        color: STRUCTURE_COLORS[kind],
                      })),
                      ...(hasPreparation ? [{ label: 'Prepared ground', color: '#a16207' }] : []),
                      ...(hasRockTop ? [{ label: 'Top of rock', color: ROCK_COLOR }] : []),
                      ...(hasBlastLevel ? [{ label: 'Blasting level', color: BLAST_COLOR }] : []),
                      { label: 'Cut', color: ROAD_CHART_COLORS.cut, swatch: 'area' as const },
                      { label: 'Fill', color: ROAD_CHART_COLORS.fill, swatch: 'area' as const },
                    ]
              }
            />
            {pinned && (
              <span
                className="text-3xs text-muted-foreground"
                data-testid="road-section-pinned-label"
                title={pinnedShiftText(pinned)}
              >
                <span
                  aria-hidden
                  className="mr-1 inline-block w-3 border-t border-dashed border-current align-middle"
                />
                Pinned {formatRoadStation(pinned.chainage)}
              </span>
            )}
            {/* Values under the pointer; nothing while it is off the section. */}
            {hovered && (
              <p
                className="hidden min-w-0 truncate text-3xs tabular-nums text-muted-foreground md:block"
                data-testid="road-section-probe"
              >
                Offset {format(hovered.x, 2)} m · ground {format(hovered.ground, 2)} m
                {!terrainOnly && finite(hovered.design) && (
                  <>
                    {' '}
                    · design {format(hovered.design, 2)} m
                    {hoveredDepth !== null &&
                      ` · ${hoveredDepth >= 0 ? 'cut' : 'fill'} ${format(Math.abs(hoveredDepth), 2)} m`}
                  </>
                )}{' '}
                · {hoveredPlace}
              </p>
            )}
          </div>
          <ReadoutGrid
            data-testid="road-section-readout"
            data-tutorial-id={terrainOnly ? undefined : 'road.section.readout'}
            items={sectionReadout}
          />
          {clipped && (
            <p role="status" data-testid="road-section-clipped" className="text-3xs leading-4 text-muted-foreground">
              {roadScale
                ? 'Whole-road scale: part of this section lies outside the frame. Turn Whole-road scale off to fit it.'
                : 'Held scale: part of this section lies outside the frame. Turn Hold scale off to fit it.'}
            </p>
          )}
          {(onShift || (!terrainOnly && onVerticalShift)) && (
            <div
              role="group"
              aria-label="Road section adjustments"
              className="flex flex-nowrap items-center gap-x-5 gap-y-1 pt-1 text-3xs text-muted-foreground md:flex-wrap"
            >
              {onShift && (
                <div role="group" aria-label="Shift alignment" className="flex shrink-0 items-center gap-1">
                  <span className="sr-only md:not-sr-only md:mr-1">Shift alignment</span>
                  <Button
                    size="2xs"
                    variant="outline"
                    className="text-3xs"
                    aria-label="Shift road left one metre"
                    onClick={() => onShift(-1)}
                  >
                    ← 1 m
                  </Button>
                  <Button
                    size="2xs"
                    variant="outline"
                    className="text-3xs"
                    aria-label="Shift road right one metre"
                    onClick={() => onShift(1)}
                  >
                    1 m →
                  </Button>
                </div>
              )}
              {!terrainOnly && onVerticalShift && (
                <div role="group" aria-label="Formation level" className="flex shrink-0 items-center gap-1">
                  <span className="sr-only md:not-sr-only md:mr-1">Formation level</span>
                  <Button
                    size="2xs"
                    variant="outline"
                    className="text-3xs"
                    aria-label="Lower formation 0.25 metres"
                    onClick={() => onVerticalShift(-0.25)}
                  >
                    ↓ 0.25 m
                  </Button>
                  <Button
                    size="2xs"
                    variant="outline"
                    className="text-3xs"
                    aria-label="Raise formation 0.25 metres"
                    onClick={() => onVerticalShift(0.25)}
                  >
                    ↑ 0.25 m
                  </Button>
                </div>
              )}
            </div>
          )}
          {engineering && engineering.layers.length > 0 && (
            <p className="text-3xs text-muted-foreground">
              User-entered ground layers:{' '}
              {engineering.layers
                .map(
                  (layer) =>
                    `${layer.name} (${format(layer.topDepthM)}–${layer.bottomDepthM === null ? 'deep' : format(layer.bottomDepthM)} m)`,
                )
                .join(' · ')}
              . Unassigned depths remain unclassified.
            </p>
          )}
          {culverts.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-label={`Select section culvert ${c.name}`}
              aria-pressed={selectedCulvertId === c.id}
              onClick={() => onSelectCulvert?.(c.id)}
              className={`block w-full rounded-md border px-1 py-0.5 text-left text-3xs ${selectedCulvertId === c.id ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300' : c.warnings.length ? 'border-transparent text-warning' : 'border-transparent text-muted-foreground'}`}
            >
              {c.name}: projected barrel · cover {format(c.coverM)} m · pipe grade {format(c.gradePercent)}% ·{' '}
              {c.complete ? 'sampled geometry complete' : 'incomplete levels or terrain'}. {c.warnings.join(' ')}
            </button>
          ))}
        </>
      }
    >
      {(width, height) => {
        const f = chartFrame(width, height, domain)
        return (
          <svg
            width={width}
            height={height}
            className="select-none touch-none"
            data-testid="road-section-chart"
            data-terrain-only={terrainOnly}
            data-station={station?.chainage ?? 0}
            data-left-width={station?.leftWidth}
            data-right-width={station?.rightWidth}
            data-held-scale={holdScale && !!held}
            data-road-scale={roadScale && !!roadFrame}
            data-domain={domain.map((n) => Number(n.toFixed(3))).join(',')}
            role="group"
            tabIndex={0}
            aria-label={`${terrainOnly ? 'Terrain' : 'Road'} cross-section at ${formatRoadStation(station?.chainage ?? 0)}. Negative offsets are left looking forward. ${CHART_MEASURE_HINT}`}
            onKeyDown={(event) => measurement.key(event)}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              const offset = eventValue(event, event.currentTarget, domain)[0]
              if (station && measurement.start(event, offset, f)) return
              if (onShift) {
                drag.current = offset
                event.currentTarget.setPointerCapture(event.pointerId)
              }
            }}
            onPointerMove={(event) => {
              const offset = eventValue(event, event.currentTarget, domain)[0]
              if (measurement.move(event, offset)) return
              setHoverOffset(offset)
              if (onShift && drag.current !== null) setShiftPreview(clamp(offset - drag.current, -20, 20))
            }}
            onPointerLeave={() => {
              if (drag.current === null) setHoverOffset(null)
            }}
            onPointerUp={(event) => {
              if (measurement.end(event)) return
              if (onShift && drag.current !== null) {
                const delta = clamp(eventValue(event, event.currentTarget, domain)[0] - drag.current, -20, 20)
                if (Math.abs(delta) > 0.1) onShift(Math.round(delta * 10) / 10)
                drag.current = null
                setShiftPreview(0)
              }
            }}
            onPointerCancel={() => {
              measurement.cancel()
              drag.current = null
              setShiftPreview(0)
            }}
          >
            <defs>
              <clipPath id={`section-${id}`}>
                <rect x={f.left} y={f.top} width={f.plotWidth} height={f.plotHeight} />
              </clipPath>
            </defs>
            <Grid
              width={width}
              height={height}
              domain={domain}
              xLabel="Offset (m) · looking up-station"
              yLabel="Elevation (m)"
            />
            <g clipPath={`url(#section-${id})`}>
              <TerrainGapBands points={points} x={f.x} top={f.top} height={f.plotHeight} />
              {pinned && (
                <g data-testid="road-section-pinned" opacity={0.45}>
                  <path
                    d={linePath(pinned.points, 'ground', f.x, f.y)}
                    fill="none"
                    stroke="currentColor"
                    className="text-muted-foreground"
                    strokeWidth={1.4}
                    strokeDasharray="4 3"
                  />
                  <path
                    d={linePath(pinned.points, 'design', f.x, f.y)}
                    fill="none"
                    stroke={ROAD_CHART_COLORS.design}
                    strokeWidth={1.6}
                    strokeDasharray="4 3"
                  />
                  <title>Pinned section at {formatRoadStation(pinned.chainage)}</title>
                </g>
              )}
              {engineering?.layers.flatMap((layer) =>
                points.slice(1).flatMap((b, index) => {
                  const a = points[index]
                  if (!finite(a.ground) || !finite(b.ground)) return []
                  const az = a.ground - layer.topDepthM,
                    bz = b.ground - layer.topDepthM
                  const bottomA = layer.bottomDepthM === null ? domain[2] : a.ground - layer.bottomDepthM
                  const bottomB = layer.bottomDepthM === null ? domain[2] : b.ground - layer.bottomDepthM
                  return [
                    <polygon
                      key={`${layer.id}-${index}`}
                      points={`${f.x(a.x)},${f.y(az)} ${f.x(b.x)},${f.y(bz)} ${f.x(b.x)},${f.y(bottomB)} ${f.x(a.x)},${f.y(bottomA)}`}
                      fill={layer.color}
                      opacity={0.12}
                    >
                      <title>{layer.name}: user-entered horizon below original ground</title>
                    </polygon>,
                  ]
                }),
              )}
              {engineering?.layers.map((layer) => (
                <path
                  key={`layer-${layer.id}`}
                  d={linePath(
                    points.map((p) => ({ ...p, ground: finite(p.ground) ? p.ground - layer.topDepthM : null })),
                    'ground',
                    f.x,
                    f.y,
                  )}
                  fill="none"
                  stroke={layer.color}
                  strokeWidth={1}
                  strokeDasharray="4 3"
                  opacity={0.85}
                />
              ))}
              {differencePolygons(hasPreparation ? preparedPoints : points, f.x, f.y).map((p, i) => (
                <polygon key={i} points={p.points} fill={p.color} opacity={0.3} />
              ))}
              <path
                d={linePath(points, 'ground', f.x, f.y)}
                fill="none"
                stroke={ROAD_CHART_COLORS.ground}
                strokeWidth={1.8}
              />
              {showSideSlopes &&
                slopeSides.map(({ side: s, line, checks, title }) => {
                  const color = checks.length ? SIDE_SLOPE_WARNING_COLOR : SIDE_SLOPE_COLOR
                  const x1 = f.x(line.from.offset),
                    y1 = f.y(line.from.z),
                    x2 = f.x(line.to.offset),
                    y2 = f.y(line.to.z)
                  // The label follows the line as drawn, toward its outer end, and stays inside the plot:
                  // a steep side slope runs its line into a corner, where the label was clipped away.
                  const text = `${s === 'left' ? 'L' : 'R'} ${signedPercent(line.percent)}${checks.length ? ' ⚠' : ''}`
                  const place = sideSlopeLabelPlacement(
                    { x1, y1, x2, y2 },
                    // About 0.62 em a character at this size, plus the halo each side.
                    {
                      width: text.length * SIDE_SLOPE_LABEL_SIZE * 0.62 + 4,
                      height: SIDE_SLOPE_LABEL_SIZE * 1.3,
                      gap: 3,
                    },
                    { left: f.left, top: f.top, right: f.left + f.plotWidth, bottom: f.top + f.plotHeight },
                  )
                  return (
                    <g
                      key={s}
                      pointerEvents="none"
                      data-testid="road-section-side-slope"
                      data-side={s}
                      data-percent={line.percent.toFixed(1)}
                    >
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={color}
                        strokeWidth={1.2}
                        strokeDasharray="6 3"
                        opacity={checks.length ? 0.9 : 0.55}
                      />
                      <text
                        transform={`translate(${place.x},${place.y}) rotate(${place.angle})`}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={SIDE_SLOPE_LABEL_SIZE}
                        fontWeight={checks.length ? 600 : 500}
                        pointerEvents="auto"
                        fill={color}
                        stroke="hsl(var(--background))"
                        strokeWidth={3}
                        paintOrder="stroke"
                      >
                        {text}
                      </text>
                      <title>{title}</title>
                    </g>
                  )
                })}
              {hasPreparation && (
                <path
                  d={linePath(preparedPoints, 'ground', f.x, f.y)}
                  fill="none"
                  stroke="#a16207"
                  strokeDasharray="5 3"
                  strokeWidth={1.8}
                  data-testid="road-prepared-ground"
                >
                  <title>Ground after stripping and key excavation</title>
                </path>
              )}
              {hasRockTop && (
                <path
                  d={linePath(rockPoints, 'ground', f.x, f.y)}
                  fill="none"
                  stroke={ROCK_COLOR}
                  strokeDasharray="2 3"
                  strokeWidth={1.6}
                  data-testid="road-rock-top"
                >
                  <title>Top of rock: ground less the depth of the shallowest rock horizon</title>
                </path>
              )}
              {hasBlastLevel && (
                <path
                  d={linePath(rockPoints, 'design', f.x, f.y)}
                  fill="none"
                  stroke={BLAST_COLOR}
                  strokeDasharray="6 2 1 2"
                  strokeWidth={1.4}
                  data-testid="road-blast-level"
                >
                  <title>Blasting level: rock above it and below the template is blasted and refilled</title>
                </path>
              )}
              {!terrainOnly &&
                courses.map((layer, layerIndex) => {
                  const widthLeft = station?.leftWidth ?? 0,
                    widthRight = station?.rightWidth ?? 0
                  return (['left', 'right'] as const).flatMap((side) => {
                    if (layer.side !== 'both' && layer.side !== side) return []
                    const below = courses.slice(0, layerIndex).filter((l) => l.side === side || l.side === 'both')
                    const lower = below.reduce((sum, l) => sum + l.depthM, 0)
                    // A course with a side slope narrows upward from the one below (`sectionStructures.ts`).
                    const sign = side === 'left' ? -1 : 1
                    const course = courseStack(courses, side, side === 'left' ? widthLeft : widthRight).find(
                      (c) => c.layer === layer,
                    )
                    const bottomEdge = sign * (course?.bottomWidthM ?? (side === 'left' ? widthLeft : widthRight)),
                      topEdge = sign * (course?.topWidthM ?? (side === 'left' ? widthLeft : widthRight))
                    const z0 = station && sectionSampleAt(station, 0).design,
                      zb = station && sectionSampleAt(station, bottomEdge).design,
                      zt = station && sectionSampleAt(station, topEdge).design
                    if (!finite(z0) || !finite(zb) || !finite(zt)) return []
                    return [
                      <polygon
                        key={`${layer.id}-${side}`}
                        points={`${f.x(0)},${f.y(z0 + lower)} ${f.x(bottomEdge)},${f.y(zb + lower)} ${f.x(topEdge)},${f.y(zt + lower + layer.depthM)} ${f.x(0)},${f.y(z0 + lower + layer.depthM)}`}
                        // Coloured by its place in this side's stack, so a course matches across the crown.
                        fill={['#d6a84b', '#a3a36e', '#8296b3'][below.length % 3]}
                        data-testid="road-section-course"
                        opacity={0.5}
                      >
                        <title>
                          {layer.name}: {layer.depthM} m{layer.materialId ? `; material ${layer.materialId}` : ''}
                        </title>
                      </polygon>,
                    ]
                  })
                })}
              {!terrainOnly &&
                station?.structures?.map((structure) => (
                  <polygon
                    key={`${structure.side}-${structure.id}`}
                    points={structure.outline.map(([x, z]) => `${f.x(x)},${f.y(z)}`).join(' ')}
                    fill={STRUCTURE_COLORS[structure.kind]}
                    fillOpacity={structure.kind === 'sub-cut' ? 0.25 : 0.6}
                    stroke={STRUCTURE_COLORS[structure.kind]}
                    strokeWidth={1.2}
                    strokeDasharray={structure.kind === 'sub-cut' ? '4 2' : undefined}
                    data-testid={`road-section-structure-${structure.kind}`}
                  >
                    <title>
                      {structure.name}: {STRUCTURE_NAMES[structure.kind]}
                      {structure.kind === 'barrier'
                        ? `, ${formatMetres(structure.heightM)} high`
                        : `, ${formatMetres(structure.heightM)} ${structure.kind === 'sub-cut' ? 'deep' : 'high'}, ${structure.areaM2.toFixed(2)} m²`}
                    </title>
                  </polygon>
                ))}
              {pipeSections.map(({ culvert, points: pipe }) => (
                <g
                  key={culvert.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`Inspect section barrel ${culvert.name}`}
                  aria-pressed={selectedCulvertId === culvert.id}
                  className="cursor-pointer"
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => onSelectCulvert?.(culvert.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      event.stopPropagation()
                      onSelectCulvert?.(culvert.id)
                    }
                  }}
                >
                  {differencePolygons(pipe, f.x, f.y).map((polygon, index) => (
                    <polygon key={index} points={polygon.points} fill={ROAD_CHART_COLORS.fill} opacity={0.3} />
                  ))}
                  <path
                    d={linePath(pipe, 'ground', f.x, f.y)}
                    fill="none"
                    stroke={selectedCulvertId === culvert.id ? ROAD_CHART_COLORS.selected : ROAD_CHART_COLORS.fill}
                    strokeWidth={selectedCulvertId === culvert.id ? 3 : 2}
                  />
                  <path
                    d={linePath(pipe, 'design', f.x, f.y)}
                    fill="none"
                    stroke={selectedCulvertId === culvert.id ? ROAD_CHART_COLORS.selected : ROAD_CHART_COLORS.fill}
                    strokeWidth={selectedCulvertId === culvert.id ? 3 : 2}
                  />
                  <title>
                    {culvert.name} projected onto the cross-section. Cover {format(culvert.coverM)} m.
                  </title>
                </g>
              ))}
              <path
                d={linePath(points, 'design', (n) => f.x(n + shiftPreview), f.y)}
                fill="none"
                stroke={ROAD_CHART_COLORS.design}
                strokeWidth={2.5}
              />
              {codePoints
                .filter((p) => p.code.endsWith('ditch-bottom') && finite(p.design))
                .map((p) => (
                  <g key={p.code} data-section-code={p.code}>
                    <circle
                      cx={f.x(p.offset + shiftPreview)}
                      cy={f.y(p.design!)}
                      r={4}
                      fill={ROAD_CHART_COLORS.ditch}
                      stroke="white"
                      strokeWidth={1}
                    />
                    <text
                      x={f.x(p.offset + shiftPreview) + (p.offset < 0 ? -6 : 6)}
                      y={f.y(p.design!) + 12}
                      textAnchor={p.offset < 0 ? 'end' : 'start'}
                      pointerEvents="none"
                      fontSize="9"
                      fill={ROAD_CHART_COLORS.ditch}
                      stroke="hsl(var(--background))"
                      strokeWidth={3}
                      paintOrder="stroke"
                    >
                      {p.side === 'left' ? 'L' : 'R'} ditch {format(p.design, 2)} m
                    </text>
                    <title>
                      {p.code}: offset {format(p.offset, 2)} m; ground {format(p.ground, 2)} m; design{' '}
                      {format(p.design, 2)} m.
                    </title>
                  </g>
                ))}
              <line
                x1={f.x(0)}
                x2={f.x(0)}
                y1={f.top}
                y2={height - f.bottom}
                stroke={ROAD_CHART_COLORS.selected}
                strokeDasharray="3 3"
              />
              {!terrainOnly &&
                station &&
                [-station.leftWidth, station.rightWidth].map((offset) => (
                  <line
                    key={offset}
                    x1={f.x(offset)}
                    x2={f.x(offset)}
                    y1={f.top + 7}
                    y2={height - f.bottom}
                    stroke={ROAD_CHART_COLORS.design}
                    strokeDasharray="2 5"
                    opacity={0.4}
                  />
                ))}
              {!terrainOnly &&
                station &&
                [station.leftDaylightM === null ? null : -Math.abs(station.leftDaylightM), station.rightDaylightM]
                  .filter(finite)
                  .map((offset) => {
                    const sample = points.reduce<Point | undefined>(
                      (best, p) => (!best || Math.abs(p.x - offset) < Math.abs(best.x - offset) ? p : best),
                      undefined,
                    )
                    return sample && finite(sample.ground) ? (
                      <circle
                        key={offset}
                        cx={f.x(offset)}
                        cy={f.y(sample.ground)}
                        r={3.5}
                        fill={ROAD_CHART_COLORS.cut}
                      >
                        <title>Daylight at {format(offset)} m</title>
                      </circle>
                    ) : null
                  })}
              {hovered && (
                <g pointerEvents="none">
                  <line
                    x1={f.x(hovered.x)}
                    x2={f.x(hovered.x)}
                    y1={f.top}
                    y2={height - f.bottom}
                    stroke="hsl(var(--foreground))"
                    strokeDasharray="2 3"
                    opacity={0.6}
                  />
                  {(['ground', 'design'] as const).map((key) =>
                    finite(hovered[key]) ? (
                      <circle
                        key={key}
                        cx={f.x(hovered.x)}
                        cy={f.y(hovered[key]!)}
                        r={3.5}
                        fill={key === 'ground' ? ROAD_CHART_COLORS.ground : ROAD_CHART_COLORS.design}
                        stroke="hsl(var(--background))"
                        strokeWidth={1}
                      />
                    ) : null,
                  )}
                </g>
              )}
            </g>
            {!terrainOnly && station && (
              <g fontSize="9" fill={ROAD_CHART_COLORS.design} stroke={ROAD_CHART_COLORS.design}>
                {[-station.leftWidth, station.rightWidth].map((offset) => (
                  <g key={`dimension-${offset}`}>
                    <line x1={f.x(0)} x2={f.x(offset)} y1={f.top + 10} y2={f.top + 10} strokeWidth={1} />
                    <line x1={f.x(offset)} x2={f.x(offset)} y1={f.top + 6} y2={f.top + 14} strokeWidth={1} />
                    <title>
                      {offset < 0 ? 'Left' : 'Right'} formation half-width: {format(Math.abs(offset))} m
                    </title>
                  </g>
                ))}
                <text
                  x={f.x(0)}
                  y={f.top + 25}
                  stroke="hsl(var(--background))"
                  strokeWidth={3}
                  paintOrder="stroke"
                  textAnchor="middle"
                >
                  L {format(station.leftWidth)} m · R {format(station.rightWidth)} m
                </text>
              </g>
            )}
            {station && (
              <g pointerEvents="none" fontSize="9.5">
                <text
                  x={f.x(0)}
                  y={f.top - 7}
                  textAnchor="middle"
                  fontWeight={600}
                  fill={ROAD_CHART_COLORS.selected}
                  data-testid="road-section-station-label"
                >
                  {formatRoadStation(station.chainage)}
                </text>
                {/* Looking up-station: the road's left is on the left, at negative offsets. */}
                <text x={f.left + 4} y={f.top + 11} fill="hsl(var(--muted-foreground))" data-section-side="left">
                  ◂ L
                </text>
                <text
                  x={width - f.right - 4}
                  y={f.top + 11}
                  textAnchor="end"
                  fill="hsl(var(--muted-foreground))"
                  data-section-side="right"
                >
                  R ▸
                </text>
              </g>
            )}
            {shiftPreview !== 0 && (
              <text x={width / 2} y={f.top + 12} fontSize="11" fill={ROAD_CHART_COLORS.design} textAnchor="middle">
                Shift {shiftPreview > 0 ? '+' : ''}
                {format(shiftPreview)} m on release
              </text>
            )}
            <ChartMeasurementBand measurement={measurement} frame={f} />
            {!station && (
              <text x={width / 2} y={height / 2} fill="hsl(var(--muted-foreground))" fontSize="12" textAnchor="middle">
                Select a road station
              </text>
            )}
          </svg>
        )
      }}
    </ChartSlot>
  )
}

// End haul is maroon, as RoadEng draws it, so it never reads as the violet mass curve.
const HAUL_CLASS_COLORS = { freehaul: '#0d9488', overhaul: '#d97706', endhaul: '#9f1239' } as const
const HAUL_CLASS_LABELS = { freehaul: 'Free haul', overhaul: 'Overhaul', endhaul: 'End haul' } as const
/** Mass-curve shading where no movement crosses in the curve's direction (nothing allocated there). */
const HAUL_UNASSIGNED_COLOR = 'hsl(var(--muted-foreground))'
/** The haul diagram's rows: the haul classes, and sidecast in the waste colour. */
const HAUL_DIAGRAM_COLORS: Record<HaulDiagramRowKey, string> = { ...HAUL_CLASS_COLORS, sidecast: '#64748b' }
/** The balance after borrow and waste: the foreground colour, so it reads in both themes. */
const AFTER_SITES_COLOR = 'hsl(var(--foreground))'
/** A diagram that ends within this of zero has closed: every surplus and deficit found a site. */
const MASS_CLOSED_M3 = 0.05

export function MassHaulChart({
  selectedRange,
  analysis,
  engineeringInputs,
  station,
  onStation,
  viewRange,
}: {
  selectedRange?: RoadSelectionRange
  analysis: RoadAnalysis
  /**
   * The road's entered haul settings and sites, which name the pits and give the classes their limits,
   * and its materials, which name the haul diagram's material filter.
   */
  engineeringInputs?: Pick<AlignmentEngineering, 'haul' | 'sites'> & Partial<Pick<AlignmentEngineering, 'materials'>>
  station: number
  onStation: (chainage: number) => void
  viewRange?: [number, number]
}) {
  const id = useId().replace(/:/g, '')
  const [showMovements, setShowMovements] = useState(false)
  const measurement = useChartMeasurement(analysis.centerline)
  const engineering = analysis.engineering
  const diagram = useMemo(() => massHaulDiagram(analysis, engineeringInputs), [analysis, engineeringInputs])
  // A hand-set balance line, read only (`balanceLine.ts`); null while the what-if is off.
  const [whatIfLevel, setWhatIfLevel] = useState<number | null>(null)
  const whatIf = useBalanceWhatIf(diagram.balance, whatIfLevel, engineeringInputs?.haul.freeHaulDistanceM ?? null)
  const haul = diagram.haul
  const rangeStart = viewRange ? clamp(viewRange[0], 0, Math.max(0, analysis.length - 1)) : 0
  const rangeEnd = viewRange
    ? clamp(viewRange[1], rangeStart + 1, Math.max(1, analysis.length))
    : Math.max(1, analysis.length)
  const points = diagram.balance.map(([x, mass]) => ({ x, ground: mass, design: 0 }))
  // Borrow and waste move the line only where a site took some; without that it is the balance itself.
  const afterSites = haul?.afterSites.some((p, i, line) => i > 0 && line[i - 1][0] === p[0]) ? haul.afterSites : null
  const balanceHere = ordinateAt(diagram.balance, station)
  const afterHere = afterSites ? ordinateAt(afterSites, station) : null
  const unknownHere = diagram.unknown.some((span) => station > span.start + 1e-6 && station < span.end - 1e-6)
  const closed = !!haul && Math.abs(haul.closingM3) <= MASS_CLOSED_M3
  const classBands = haul?.classes.some((band) => band.spans.length) ? haul.classes : []
  // The curve the chart draws, shaded by the haul class of the material crossing each station
  // (`haulDiagram.ts`) once the haul plan is allocated; before that it keeps surplus and deficit.
  const shadeLine = afterSites ?? diagram.balance
  const movements = engineering?.movements
  const shading = useMemo(
    () => (haul && movements?.length ? haulShading(shadeLine, movements) : null),
    [haul, movements, shadeLine],
  )
  const nearbyMovements = [...(engineering?.movements ?? [])]
    .filter(
      (movement) =>
        Math.max(movement.fromChainage, movement.toChainage) >= rangeStart &&
        Math.min(movement.fromChainage, movement.toChainage) <= rangeEnd,
    )
    .sort((a, b) => {
      const proximity = (movement: typeof a) =>
        Math.max(
          0,
          Math.min(movement.fromChainage, movement.toChainage) - station,
          station - Math.max(movement.fromChainage, movement.toChainage),
        )
      return proximity(a) - proximity(b) || b.transportedVolumeM3 - a.transportedVolumeM3
    })
    .slice(0, 5)
  const inView = <T extends readonly [number, number]>(line: readonly T[]) =>
    line
      .filter(
        (p, i) =>
          (p[0] >= rangeStart && p[0] <= rangeEnd) ||
          (p[0] < rangeStart && line[i + 1]?.[0] > rangeStart) ||
          (p[0] > rangeEnd && line[i - 1]?.[0] < rangeEnd),
      )
      .map((p) => p[1])
  const values = [0, ...inView(diagram.balance), ...inView(afterSites ?? [])]
  const [paddedLow, paddedHigh] = extent(values, 10)
  // Zero is a real edge of the balance: a line that never goes negative starts the axis at 0 rather
  // than padding into a deficit it never has, and one that never goes positive ends it there.
  const valueLow = Math.min(...values) >= 0 ? 0 : paddedLow
  const high = Math.max(...values) <= 0 && valueLow < 0 ? 0 : paddedHigh
  // The class bands take the foot of the plot, so the curve is kept clear of them; that strip is
  // not balance, so the axis gives it no ticks.
  const low = classBands.length ? valueLow - (high - valueLow) * 0.12 : valueLow
  const domain: Domain = [rangeStart, rangeEnd, low, high]
  const classRange = (band: HaulClassBand) =>
    band.fromM === null
      ? ''
      : band.toM === null
        ? ` over ${format(band.fromM)} m`
        : ` ${format(band.fromM)}–${format(band.toM)} m`
  return (
    <ChartSlot
      measurement={{ reading: measurement, formatEndpoint: formatRoadStation }}
      footer={
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <AnalysisFigureButton
              build={() =>
                plots.lines('Mass haul · full alignment', 'Chainage (m)', 'Balance (m³)', [
                  {
                    name: engineering ? 'Usable compacted cut − fill' : 'Cumulative cut × factor − fill',
                    points: diagram.balance,
                  },
                  ...(afterSites ? [{ name: 'After borrow and waste', points: afterSites }] : []),
                ])
              }
            />
            <Legend
              title="Curve"
              items={[
                {
                  label: engineering ? 'Usable compacted cut − fill' : 'Cumulative cut × factor − fill',
                  color: ROAD_CHART_COLORS.mass,
                },
                ...(afterSites
                  ? [{ label: 'After borrow and waste', color: AFTER_SITES_COLOR, swatch: 'dashed' as const }]
                  : []),
              ]}
            />
            {shading ? (
              <Legend
                title="Haul class"
                testId="road-haul-classes"
                items={[
                  ...(haul?.classes ?? [])
                    .filter((band) => shading.some((s) => s.parts.some((part) => part.category === band.category)))
                    .map((band) => ({
                      label: band.label,
                      color: HAUL_CLASS_COLORS[band.category],
                      swatch: 'area' as const,
                      detail: `${classRange(band).trim()} · ${format(band.compactedM3, 0)} m³${band.bankM3 > 0 ? ` + ${format(band.bankM3, 0)} bank m³ waste` : ''}`,
                    })),
                  ...(shading.some((s) => s.parts.some((part) => part.category === 'unassigned'))
                    ? [{ label: 'Not allocated', color: HAUL_UNASSIGNED_COLOR, swatch: 'area' as const }]
                    : []),
                ]}
              />
            ) : (
              <Legend
                title="Balance"
                items={[
                  { label: 'Surplus', color: ROAD_CHART_COLORS.cut, swatch: 'area' },
                  { label: 'Deficit', color: ROAD_CHART_COLORS.fill, swatch: 'area' },
                ]}
              />
            )}
            {diagram.unknown.length > 0 && (
              <Legend items={[{ label: 'Earthwork unknown (hatched)', color: '#b45309', swatch: 'area' }]} />
            )}
          </div>
          {/* The what-if button ends the readouts' line; once open, its panel takes the width below. One
              instance either way, so closing it hands focus back to its button. */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <MassReadouts
              items={[
                {
                  label: `At ${formatRoadStation(station)}`,
                  value: `${format(balanceHere)} m³`,
                  testId: 'road-mass-cursor',
                  note: unknownHere
                    ? 'earthwork unknown here, carried across'
                    : afterHere !== null
                      ? `${format(afterHere)} m³ after borrow and waste`
                      : undefined,
                },
                {
                  label: 'End',
                  value: `${format(diagram.endBalanceM3)} m³`,
                  testId: 'road-mass-end',
                  note:
                    [
                      haul &&
                        (closed
                          ? 'closes at 0 m³ after borrow and waste'
                          : `${format(haul.closingM3)} m³ after borrow and waste`),
                      diagram.unknownLengthM > 0 &&
                        `leaves out ${format(diagram.unknownLengthM)} m of unknown earthwork`,
                    ]
                      .filter(Boolean)
                      .join(' · ') || undefined,
                },
                ...((engineering?.haul.unallocatedWasteM3 ?? 0) > MASS_CLOSED_M3
                  ? [
                      {
                        label: 'No waste site with room',
                        value: `${format(engineering!.haul.unallocatedWasteM3)} bank m³ cut`,
                        tone: 'warning' as const,
                      },
                    ]
                  : []),
                ...((engineering?.haul.unallocatedBorrowM3 ?? 0) > MASS_CLOSED_M3
                  ? [
                      {
                        label: 'No borrow site with room',
                        value: `${format(engineering!.haul.unallocatedBorrowM3)} m³ fill`,
                        tone: 'warning' as const,
                      },
                    ]
                  : []),
              ]}
            />
            <div className={whatIf.result ? 'basis-full' : 'ml-auto'}>
              <BalanceWhatIfPanel
                result={whatIf.result}
                range={whatIf.range}
                freeHaulM={engineeringInputs?.haul.freeHaulDistanceM ?? null}
                onLevel={setWhatIfLevel}
                onOpen={() => setWhatIfLevel(0)}
                onClose={() => setWhatIfLevel(null)}
                onStation={onStation}
              />
            </div>
          </div>
          <MassHaulTables
            diagram={diagram}
            sites={engineeringInputs?.sites}
            freeHaulM={engineeringInputs?.haul.freeHaulDistanceM ?? null}
            onStation={onStation}
          />
          {haul && haul.pits.length > 0 && (
            <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-3xs" data-testid="road-mass-pits">
              {haul.pits.map((pit) => (
                <button
                  key={pit.siteId}
                  className="underline decoration-dotted"
                  title="Select this site's road station"
                  onClick={() => onStation(pit.chainage)}
                >
                  {pit.kind === 'borrow' ? 'Borrow' : 'Waste'} · {pit.name} at {formatRoadStation(pit.chainage)}:{' '}
                  {format(pit.volumeM3)} {pit.volumeBasis} m³
                </button>
              ))}
            </p>
          )}
          <p className="text-3xs text-muted-foreground">
            {engineering
              ? 'Material reuse and compaction follow the entered assumptions. '
              : 'Balance of computed earthwork. '}
            The balance counts known earthwork only.
            {afterSites &&
              ' Each site steps the dashed line at its road station; above zero the net haul runs up-station, below zero down-station.'}
            {shading &&
              ' The area under the curve is shaded by the haul class of the material crossing each station; arrows point the way it moves.'}
            {classBands.length > 0 &&
              ' The bars at the foot of the plot mark the road each haul class moves material over.'}
          </p>
          {haul && engineering && engineering.movements.length > 0 && (
            <HaulDiagramStrip
              movements={engineering.movements}
              materials={engineeringInputs?.materials}
              domain={domain}
              station={station}
              onStation={onStation}
            />
          )}
          {engineering?.haul.enabled && nearbyMovements.length > 0 && (
            <div className="-mx-3 border-t" data-testid="road-haul-movements">
              <button
                className="flex w-full justify-between px-3 py-1 text-3xs text-muted-foreground hover:bg-muted"
                aria-expanded={showMovements}
                onClick={() => setShowMovements((value) => !value)}
              >
                <span>
                  Haul movements nearest the cursor · {nearbyMovements.length} of {engineering.movements.length}
                </span>
                <span>{showMovements ? 'Hide −' : 'Show +'}</span>
              </button>
              {showMovements && (
                <SizedChart height={nearbyMovements.length * 24 + 4}>
                  {(width) => {
                    const frame = chartFrame(width, 100, domain)
                    return (
                      <svg
                        width={width}
                        height={nearbyMovements.length * 24 + 4}
                        role="group"
                        aria-label="Computed haul movement endpoints; select either end to inspect its road station"
                      >
                        <defs>
                          <clipPath id={`haul-range-${id}`}>
                            <rect
                              x={frame.left}
                              y={0}
                              width={frame.plotWidth}
                              height={nearbyMovements.length * 24 + 4}
                            />
                          </clipPath>
                          <marker
                            id={`haul-arrow-${id}`}
                            viewBox="0 0 10 10"
                            refX="9"
                            refY="5"
                            markerWidth="5"
                            markerHeight="5"
                            orient="auto-start-reverse"
                          >
                            <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
                          </marker>
                        </defs>
                        {nearbyMovements.map((movement, index) => {
                          const fromX = frame.x(movement.fromChainage),
                            toX = frame.x(movement.toChainage),
                            y = index * 24 + 18
                          const detail = `${movement.kind}: ${formatRoadStation(movement.fromChainage)} to ${formatRoadStation(movement.toChainage)}; ${format(movement.transportedVolumeM3)} ${movement.volumeBasis} m³; ${format(movement.distanceM)} m; ${HAUL_CLASS_LABELS[movement.category]}; CAD ${format(movement.haulCost, 2)} haul cost.`
                          return (
                            <g key={movement.id}>
                              <title>{detail}</title>
                              <text x={3} y={y + 3} fontSize="9" fill="hsl(var(--muted-foreground))">
                                {movement.kind === 'cut-to-fill' ? 'C → F' : movement.kind}
                              </text>
                              <g clipPath={`url(#haul-range-${id})`}>
                                <line
                                  x1={fromX}
                                  x2={toX}
                                  y1={y}
                                  y2={y}
                                  stroke={HAUL_CLASS_COLORS[movement.category]}
                                  strokeWidth={2}
                                  markerEnd={`url(#haul-arrow-${id})`}
                                />
                                <text
                                  x={(fromX + toX) / 2}
                                  y={y - 5}
                                  textAnchor="middle"
                                  fontSize="8"
                                  fill="hsl(var(--muted-foreground))"
                                >
                                  {format(movement.transportedVolumeM3, 0)} {movement.volumeBasis} m³ ·{' '}
                                  {HAUL_CLASS_LABELS[movement.category]}
                                </text>
                                {[
                                  { x: fromX, chainage: movement.fromChainage, name: 'source' },
                                  { x: toX, chainage: movement.toChainage, name: 'destination' },
                                ]
                                  .filter(
                                    (endpoint) => endpoint.chainage >= rangeStart && endpoint.chainage <= rangeEnd,
                                  )
                                  .map((endpoint) => (
                                    <g
                                      key={endpoint.name}
                                      role="button"
                                      tabIndex={0}
                                      aria-label={`${movement.kind} ${endpoint.name} at ${formatRoadStation(endpoint.chainage)}`}
                                      className="cursor-pointer outline-none focus-visible:[&>circle]:stroke-foreground"
                                      onClick={() => onStation(endpoint.chainage)}
                                      onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                          event.preventDefault()
                                          onStation(endpoint.chainage)
                                        }
                                      }}
                                    >
                                      <circle cx={endpoint.x} cy={y} r={7} fill="transparent" />
                                      <circle
                                        cx={endpoint.x}
                                        cy={y}
                                        r={3}
                                        fill={HAUL_CLASS_COLORS[movement.category]}
                                      />
                                    </g>
                                  ))}
                              </g>
                            </g>
                          )
                        })}
                        <line
                          x1={frame.x(station)}
                          x2={frame.x(station)}
                          y1={0}
                          y2={nearbyMovements.length * 24 + 4}
                          stroke={ROAD_CHART_COLORS.selected}
                          strokeWidth={1}
                          pointerEvents="none"
                        />
                      </svg>
                    )
                  }}
                </SizedChart>
              )}
            </div>
          )}
        </>
      }
    >
      {(width, height) => {
        const f = chartFrame(width, height, domain)
        const bandTop = f.top + f.plotHeight - classBands.length * 5 - 1
        return (
          <svg
            width={width}
            height={height}
            role="group"
            tabIndex={0}
            aria-label={`Earthwork mass balance. Click or use left and right arrows to select a road station. ${CHART_MEASURE_HINT}`}
            data-testid="road-mass-chart"
            data-range-start={rangeStart}
            data-range-end={rangeEnd}
            className="select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onPointerDown={(event) => {
              if (event.button !== 0) return
              const chainage = eventValue(event, event.currentTarget, domain)[0]
              if (measurement.start(event, chainage, f)) return
              event.currentTarget.setPointerCapture(event.pointerId)
              onStation(chainage)
            }}
            onPointerMove={(event) => {
              const chainage = eventValue(event, event.currentTarget, domain)[0]
              if (measurement.move(event, chainage)) return
              if (event.buttons === 1) onStation(chainage)
            }}
            onPointerUp={(event) => measurement.end(event)}
            onPointerCancel={() => measurement.cancel()}
            onKeyDown={(event) => {
              if (!measurement.key(event)) selectWithKeyboard(event, station, analysis.length, onStation)
            }}
          >
            <defs>
              <clipPath id={`mass-${id}`}>
                <rect x={f.left} y={f.top} width={f.plotWidth} height={f.plotHeight} />
              </clipPath>
            </defs>
            <Grid
              width={width}
              height={height}
              domain={domain}
              xLabel="Chainage (m)"
              yLabel="Cumulative balance (m³)"
              stationTicks
              yFloor={classBands.length ? valueLow : undefined}
            />
            <g clipPath={`url(#mass-${id})`}>
              <SelectionBand range={selectedRange} frame={f} />
              <g data-testid="road-mass-unknown">
                <HatchedSpans
                  spans={diagram.unknown.map((span) => [span.start, span.end])}
                  x={f.x}
                  top={f.top}
                  height={f.plotHeight}
                  title={(start, end) =>
                    `Earthwork unknown between ${formatRoadStation(start)} and ${formatRoadStation(end)}: an incomplete section. The balance is carried across.`
                  }
                />
              </g>
              {shading ? (
                <g data-testid="road-mass-haul-shading">
                  {shading.flatMap((segment, i) =>
                    segment.parts.map((part) => (
                      <polygon
                        key={`${i}-${part.category}`}
                        data-class={part.category}
                        points={[
                          [segment.x0, segment.y0 * part.from],
                          [segment.x1, segment.y1 * part.from],
                          [segment.x1, segment.y1 * part.to],
                          [segment.x0, segment.y0 * part.to],
                        ]
                          .map(([x, y]) => `${f.x(x).toFixed(2)},${f.y(y).toFixed(2)}`)
                          .join(' ')}
                        fill={part.category === 'unassigned' ? HAUL_UNASSIGNED_COLOR : HAUL_CLASS_COLORS[part.category]}
                        opacity={part.category === 'unassigned' ? 0.15 : 0.32}
                      />
                    )),
                  )}
                </g>
              ) : (
                differencePolygons(points, f.x, f.y).map((p, i) => (
                  <polygon key={i} points={p.points} fill={p.color} opacity={0.2} />
                ))
              )}
              <line
                x1={f.left}
                x2={width - f.right}
                y1={f.y(0)}
                y2={f.y(0)}
                stroke="hsl(var(--muted-foreground))"
                strokeDasharray="4 4"
              />
              <HaulDirectionArrows line={shadeLine} frame={f} minPeakM3={(high - valueLow) * 0.04} />
              <path
                d={linePath(points, 'ground', f.x, f.y)}
                stroke={ROAD_CHART_COLORS.mass}
                strokeWidth={2}
                fill="none"
              />
              {afterSites && (
                <path
                  data-testid="road-mass-after-sites"
                  d={afterSites
                    .map(([x, y], i) => `${i ? 'L' : 'M'}${f.x(x).toFixed(2)},${f.y(y).toFixed(2)}`)
                    .join(' ')}
                  stroke={AFTER_SITES_COLOR}
                  strokeWidth={1.6}
                  strokeDasharray="5 3"
                  fill="none"
                />
              )}
              {afterSites &&
                haul!.pits.map((pit, index) => {
                  const x = f.x(pit.chainage)
                  const before = ordinateAt(afterSites, pit.chainage, 'before') ?? 0,
                    after = ordinateAt(afterSites, pit.chainage) ?? 0
                  const borrow = pit.kind === 'borrow'
                  const color = borrow ? ROAD_CHART_COLORS.fill : ROAD_CHART_COLORS.cut
                  // A label sits beside its pit, flipping near the right edge and stepping down when pits crowd.
                  const flip = x > f.left + f.plotWidth - 120
                  return (
                    <g key={pit.siteId} data-testid="road-mass-pit" data-kind={pit.kind} data-chainage={pit.chainage}>
                      <title>
                        {`${borrow ? 'Borrow' : 'Waste'} · ${pit.name} at ${formatRoadStation(pit.chainage)}: ${format(pit.volumeM3)} ${pit.volumeBasis} m³. The balance steps ${format(pit.stepM3)} m³ here.`}
                      </title>
                      <line x1={x} x2={x} y1={f.y(before)} y2={f.y(after)} stroke={color} strokeWidth={3} />
                      <path
                        d={
                          borrow
                            ? `M${x - 5},${f.top + 9} L${x + 5},${f.top + 9} L${x},${f.top + 1} z`
                            : `M${x - 5},${f.top + 1} L${x + 5},${f.top + 1} L${x},${f.top + 9} z`
                        }
                        fill={color}
                      />
                      <text
                        x={x + (flip ? -8 : 8)}
                        y={f.top + 9 + (index % 3) * 10}
                        textAnchor={flip ? 'end' : 'start'}
                        fontSize="9"
                        fill="hsl(var(--foreground))"
                      >
                        {borrow ? 'Borrow' : 'Waste'} {format(pit.volumeM3, 0)} m³
                      </text>
                    </g>
                  )
                })}
              {classBands.map((band, row) =>
                band.spans.map((span) => (
                  <rect
                    key={`${band.category}-${span.start}`}
                    data-testid="road-mass-class-span"
                    data-class={band.category}
                    x={f.x(span.start)}
                    y={bandTop + row * 5}
                    width={Math.max(1, f.x(span.end) - f.x(span.start))}
                    height={4}
                    fill={HAUL_CLASS_COLORS[band.category]}
                  >
                    <title>
                      {`${band.label}${classRange(band)}: material moves over ${formatRoadStation(span.start)}–${formatRoadStation(span.end)}`}
                    </title>
                  </rect>
                )),
              )}
              {whatIf.result && (
                <BalanceLineOverlay
                  result={whatIf.result}
                  range={whatIf.range}
                  frame={f}
                  domainY={[low, high]}
                  onLevel={setWhatIfLevel}
                  onClose={() => setWhatIfLevel(null)}
                />
              )}
              <line
                x1={f.x(station)}
                x2={f.x(station)}
                y1={f.top}
                y2={height - f.bottom}
                stroke={ROAD_CHART_COLORS.selected}
                strokeWidth={1.4}
              />
            </g>
            <ChartMeasurementBand measurement={measurement} frame={f} />
          </svg>
        )
      }}
    </ChartSlot>
  )
}

/**
 * The road's grade along its length (`gradeDiagram.ts`): the design grade as steps over the
 * intervals its stations describe, the ground grade over chords of at least
 * `GROUND_GRADE_CHORD_M`, and dashed lines at the grade standard's limits for each direction.
 * Red and amber bands are the stretches the grade standard flags, the same rows as the Review.
 */
export function GradeChart({
  selectedRange,
  analysis,
  alignment,
  rule,
  terrainOnly = false,
  station,
  onStation,
  viewRange,
  average,
  onAverageChange,
  strip = false,
  sharedMeasurement,
}: {
  selectedRange?: RoadSelectionRange
  analysis: RoadAnalysis
  alignment: Pick<Alignment, 'vertical'>
  /** `gradeRule(project.settings, project.standards)`, as the profile and Review read it. */
  rule: GradeRule
  terrainOnly?: boolean
  station: number
  onStation: (chainage: number) => void
  viewRange?: [number, number]
  /** The page's rolling-average settings (`useGradeAverage`), shared by every grade chart. */
  average: GradeAverageSettings
  onAverageChange: (patch: Partial<GradeAverageSettings>) => void
  strip?: boolean
  /** One Shift-click measurement shared with the profile above the strip; the profile prints its readout. */
  sharedMeasurement?: ReturnType<typeof useChartMeasurement>
}) {
  const id = useId().replace(/:/g, '')
  const headerControls = useChartHeaderControls()
  const ownMeasurement = useChartMeasurement(analysis.centerline)
  const measurement = sharedMeasurement ?? ownMeasurement
  // As a strip under the profile the plot starts just below it, so the two read as one chart.
  const top = strip ? 6 : 24
  const diagram = useMemo(
    () => gradeDiagram(analysis.stations, alignment, rule, { terrainOnly }),
    [analysis.stations, alignment, rule, terrainOnly],
  )
  const showDesign = !terrainOnly && !diagram.groundFollowing
  // Each averaged line is drawn in its own grade line's colour; the lines under it are faded.
  const averages = useMemo(() => {
    if (!average.enabled) return []
    const coverage = average.minCoveragePercent / 100
    const series = showDesign ? average.series : 'ground'
    const lines: { key: 'ground' | 'design'; label: string; color: string; points: RollingGradePoint[] }[] = []
    if (series !== 'design')
      lines.push({
        key: 'ground',
        label: 'Ground',
        color: ROAD_CHART_COLORS.ground,
        points: rollingGrade(groundGradeIntervals(analysis.stations), average.windowM, coverage),
      })
    if (series !== 'ground')
      lines.push({
        key: 'design',
        label: 'Design',
        color: ROAD_CHART_COLORS.design,
        points: rollingGrade(diagram.design, average.windowM, coverage),
      })
    return lines
  }, [average, showDesign, analysis.stations, diagram.design])
  const averaged = averages.length > 0
  const elevations = useMemo(
    () => analysis.stations.map((s) => ({ x: s.chainage, ground: s.groundElevation, design: s.designElevation })),
    [analysis.stations],
  )
  const averageAt = (points: RollingGradePoint[]) =>
    points.reduce<RollingGradePoint | null>(
      (best, p) => (!best || Math.abs(p.chainage - station) < Math.abs(best.chainage - station) ? p : best),
      null,
    )?.gradePercent ?? null
  const windowText = `${format(average.windowM, 0)} m average`
  const rangeStart = viewRange ? clamp(viewRange[0], 0, Math.max(0, analysis.length - 1)) : 0
  const rangeEnd = viewRange
    ? clamp(viewRange[1], rangeStart + 1, Math.max(1, analysis.length))
    : Math.max(1, analysis.length)
  const inView = (start: number, end: number) => end >= rangeStart && start <= rangeEnd
  const values = [
    0,
    diagram.limits.rising.percent,
    diagram.limits.falling.percent,
    ...diagram.design.filter((s) => inView(s.start, s.end)).map((s) => s.gradePercent),
    ...diagram.ground.filter((p) => inView(p.start, p.end)).map((p) => p.gradePercent),
    ...averages.flatMap((line) => line.points.filter((p) => inView(p.start, p.end)).map((p) => p.gradePercent)),
  ]
  const [low, high] = extent(values, 4)
  const domain: Domain = [rangeStart, rangeEnd, low, high]
  const designHere = diagram.design.find((s) => station >= s.start - 1e-6 && station < s.end)?.gradePercent ?? null
  // The chord whose middle is nearest the cursor among those that span it.
  const groundHere =
    diagram.ground
      .filter((p) => station >= p.start - 1e-6 && station <= p.end + 1e-6)
      .sort((a, b) => Math.abs(a.chainage - station) - Math.abs(b.chainage - station))[0] ?? null
  const flaggedHere = diagram.spans.find((s) => station >= s.start - 1e-6 && station <= s.end + 1e-6)
  const sideText = (side: 'adverse' | 'favourable' | 'either') => (side === 'either' ? '' : ` ${side}`)
  const limitLabel = (line: { percent: number; side: 'adverse' | 'favourable' | 'either' }) =>
    `${signedValue(line.percent)}${sideText(line.side)}`
  const groundGaps = (() => {
    const gaps: Array<[number, number]> = []
    for (const p of diagram.ground) {
      if (p.gradePercent !== null) continue
      const previous = gaps.at(-1)
      if (previous && p.start <= previous[1]) previous[1] = Math.max(previous[1], p.end)
      else gaps.push([p.start, p.end])
    }
    return gaps
  })()
  const options = (
    <GradeAverageOptions
      settings={average}
      onChange={onAverageChange}
      designShown={showDesign}
      inHeader={!!headerControls}
    />
  )
  return (
    <ChartSlot
      measurement={
        sharedMeasurement
          ? undefined
          : {
              reading: measurement,
              formatEndpoint: formatRoadStation,
              // The same readings as the profile's measurement: net rise over the measured run.
              slopes: (start, end) => [
                { label: 'Avg ground slope', percent: averageSlopePercent(elevations, 'ground', start, end) },
                ...(showDesign
                  ? [{ label: 'Avg formation grade', percent: averageSlopePercent(elevations, 'design', start, end) }]
                  : []),
              ],
            }
      }
      footer={
        !strip && (
          <>
            <AnalysisFigureButton
              build={() =>
                plots.lines('Ground and design grades', 'Chainage (m)', '%', [
                  { name: 'Ground', points: diagram.ground.map((p) => [p.chainage, p.gradePercent]) },
                  ...(showDesign
                    ? [
                        {
                          name: 'Design',
                          points: diagram.design.flatMap((p) => [
                            [p.start, p.gradePercent] as const,
                            [p.end, p.gradePercent] as const,
                          ]),
                        },
                      ]
                    : []),
                ])
              }
            />
            <Legend
              items={[
                ...(showDesign ? [{ label: 'Design grade', color: ROAD_CHART_COLORS.design }] : []),
                { label: `Ground grade (over ${GROUND_GRADE_CHORD_M} m or more)`, color: ROAD_CHART_COLORS.ground },
                { label: 'Grade limit', color: 'hsl(var(--muted-foreground))' },
                ...(diagram.spans.some((s) => s.kind === 'breach')
                  ? [{ label: 'Over the standard', color: GRADE_TROUBLE_COLOR }]
                  : []),
                ...(diagram.spans.some((s) => s.kind === 'pitch')
                  ? [{ label: 'Short pitch allowed', color: SHORT_PITCH_COLOR }]
                  : []),
                ...(groundGaps.length ? [{ label: 'Terrain missing (hatched)', color: '#b45309' }] : []),
                ...averages.map((line) => ({ label: `${line.label} · ${windowText}`, color: line.color })),
              ]}
            />
            <p className="text-3xs" data-testid="road-grade-cursor">
              {formatRoadStation(station)}
              {showDesign && ` · design ${designHere === null ? '—' : signedValue(designHere)}`}
              {` · ground ${groundHere?.gradePercent == null ? 'unknown' : signedValue(groundHere.gradePercent)}`}
              {flaggedHere && (flaggedHere.kind === 'breach' ? ' · over the standard' : ' · short pitch allowed')}
              {averages.map((line) => {
                const here = averageAt(line.points)
                return ` · ${line.label.toLowerCase()} ${windowText} ${here === null ? 'unknown' : signedValue(here)}`
              })}
            </p>
            <p className="text-3xs" data-testid="road-grade-summary">
              Limits {limitLabel(diagram.limits.rising)} climbing, {limitLabel(diagram.limits.falling)} descending
              {diagram.shortPitch &&
                ` · short pitches to ${format(diagram.shortPitch.percent)}% for ${format(diagram.shortPitch.maxLengthM)} m`}
              {diagram.steepest &&
                ` · steepest ${signedValue(diagram.steepest.percent)} at ${formatRoadStation(diagram.steepest.chainage)}`}
              {!terrainOnly &&
                (diagram.breachLengthM > 0
                  ? ` · ${format(diagram.breachLengthM, 0)} m over the standard`
                  : diagram.steepest
                    ? ' · within the standard'
                    : '')}
              {averages.map((line) => {
                const steepest = steepestAverage(line.points)
                return steepest
                  ? ` · steepest ${line.label.toLowerCase()} ${windowText} ${signedValue(steepest.percent)} at ${formatRoadStation(steepest.chainage)}`
                  : ''
              })}
            </p>
            <p className="text-3xs text-muted-foreground">
              {terrainOnly
                ? 'Ground grade along the terrain profile. '
                : diagram.groundFollowing
                  ? 'No profile is designed, so the road follows the ground and is judged on its grade between stations. '
                  : 'Each design grade holds over the interval ahead of its station. '}
              Positive grades climb up-station. The ground line reads each chord between calculated stations, never
              between them.
              {averaged &&
                ` The ${windowText} is the length-weighted mean grade centred on each point, for reading only: the standard still judges the station grades.`}
            </p>
          </>
        )
      }
    >
      {(width, height) => {
        const f = chartFrame(width, height, domain, top)
        const designPath = diagram.design
          .map((s, i, steps) => {
            const joined = i > 0 && Math.abs(steps[i - 1].end - s.start) < 1e-6
            const y = f.y(s.gradePercent).toFixed(2)
            return `${joined ? 'L' : 'M'}${f.x(s.start).toFixed(2)},${y} L${f.x(s.end).toFixed(2)},${y}`
          })
          .join(' ')
        let groundPath = ''
        let open = false
        for (const p of diagram.ground) {
          if (p.gradePercent === null) {
            open = false
            continue
          }
          groundPath += `${open ? 'L' : 'M'}${f.x(p.chainage).toFixed(2)},${f.y(p.gradePercent).toFixed(2)} `
          open = true
        }
        const averagePaths = averages.map((line) => {
          let d = ''
          let joined = false
          for (const p of line.points) {
            if (p.gradePercent === null) {
              joined = false
              continue
            }
            d += `${joined ? 'L' : 'M'}${f.x(p.chainage).toFixed(2)},${f.y(p.gradePercent).toFixed(2)} `
            joined = true
          }
          return { ...line, d }
        })
        const limitLines = [diagram.limits.rising, diagram.limits.falling]
        const pitchLines = diagram.shortPitch
          ? [diagram.shortPitch.percent, -diagram.shortPitch.percent].filter(
              (percent) =>
                Math.abs(percent) >
                Math.abs(percent > 0 ? diagram.limits.rising.percent : diagram.limits.falling.percent) + 1e-6,
            )
          : []
        return (
          <>
            {!headerControls && <div className="absolute right-1 top-0 z-10">{options}</div>}
            <svg
              width={width}
              height={height}
              role="group"
              tabIndex={0}
              aria-label={`Road grade along its length. Click or use left and right arrows to select a road station. ${CHART_MEASURE_HINT}`}
              data-testid="road-grade-chart"
              data-range-start={rangeStart}
              data-range-end={rangeEnd}
              className="select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onPointerDown={(event) => {
                if (event.button !== 0) return
                const chainage = eventValue(event, event.currentTarget, domain, top)[0]
                if (measurement.start(event, chainage, f)) return
                event.currentTarget.setPointerCapture(event.pointerId)
                onStation(chainage)
              }}
              onPointerMove={(event) => {
                const chainage = eventValue(event, event.currentTarget, domain, top)[0]
                if (measurement.move(event, chainage)) return
                if (event.buttons === 1) onStation(chainage)
              }}
              onPointerUp={(event) => measurement.end(event)}
              onPointerCancel={() => measurement.cancel()}
              onKeyDown={(event) => {
                if (!measurement.key(event)) selectWithKeyboard(event, station, analysis.length, onStation)
              }}
            >
              <defs>
                <clipPath id={`grade-${id}`}>
                  <rect x={f.left} y={f.top} width={f.plotWidth} height={f.plotHeight} />
                </clipPath>
              </defs>
              <Grid
                width={width}
                height={height}
                domain={domain}
                xLabel="Chainage (m)"
                yLabel="Grade (%)"
                stationTicks
                top={top}
              />
              <g clipPath={`url(#grade-${id})`}>
                <SelectionBand range={selectedRange} frame={f} />
                <g data-testid="road-grade-flags">
                  {diagram.spans.map((span) => (
                    <rect
                      key={`${span.kind}-${span.start}`}
                      data-kind={span.kind}
                      x={f.x(span.start)}
                      y={f.top}
                      width={Math.max(1, f.x(span.end) - f.x(span.start))}
                      height={f.plotHeight}
                      fill={span.kind === 'breach' ? GRADE_TROUBLE_COLOR : SHORT_PITCH_COLOR}
                      opacity={0.14}
                    >
                      <title>
                        {`${span.kind === 'breach' ? 'Over the grade standard' : 'Short pitch allowed'}: ${formatRoadStation(span.start)}–${formatRoadStation(span.end)}`}
                      </title>
                    </rect>
                  ))}
                </g>
                <HatchedSpans
                  spans={groundGaps}
                  x={f.x}
                  top={f.top}
                  height={f.plotHeight}
                  title={(start, end) =>
                    `Ground grade unknown between ${formatRoadStation(start)} and ${formatRoadStation(end)}: terrain is missing.`
                  }
                />
                <line
                  x1={f.left}
                  x2={width - f.right}
                  y1={f.y(0)}
                  y2={f.y(0)}
                  stroke="hsl(var(--muted-foreground))"
                  strokeOpacity={0.6}
                />
                {limitLines.map((line) => (
                  <g key={line.percent} data-testid="road-grade-limit" data-percent={line.percent}>
                    <line
                      x1={f.left}
                      x2={width - f.right}
                      y1={f.y(line.percent)}
                      y2={f.y(line.percent)}
                      stroke="hsl(var(--muted-foreground))"
                      strokeDasharray="5 4"
                    />
                    <text
                      x={width - f.right - 4}
                      y={f.y(line.percent) + (line.percent > 0 ? -4 : 11)}
                      textAnchor="end"
                      fontSize="9"
                      fill="hsl(var(--muted-foreground))"
                    >
                      Limit {limitLabel(line)}
                    </text>
                  </g>
                ))}
                {pitchLines.map((percent) => (
                  <line
                    key={percent}
                    data-testid="road-grade-pitch-limit"
                    x1={f.left}
                    x2={width - f.right}
                    y1={f.y(percent)}
                    y2={f.y(percent)}
                    stroke={SHORT_PITCH_COLOR}
                    strokeDasharray="2 3"
                  />
                ))}
                {groundPath && (
                  <path
                    data-testid="road-grade-ground"
                    d={groundPath}
                    stroke={ROAD_CHART_COLORS.ground}
                    strokeWidth={showDesign ? 1.2 : 1.8}
                    strokeOpacity={averaged ? 0.35 : showDesign ? 0.75 : 1}
                    fill="none"
                  />
                )}
                {showDesign && designPath && (
                  <path
                    data-testid="road-grade-design"
                    d={designPath}
                    stroke={ROAD_CHART_COLORS.design}
                    strokeWidth={2}
                    strokeOpacity={averaged ? 0.4 : 1}
                    fill="none"
                  />
                )}
                {averagePaths.map(
                  (line) =>
                    line.d && (
                      <path
                        key={line.key}
                        data-testid="road-grade-average"
                        data-series={line.key}
                        d={line.d}
                        stroke={line.color}
                        strokeWidth={2.8}
                        strokeLinejoin="round"
                        fill="none"
                      >
                        <title>{`${line.label} grade · ${windowText}`}</title>
                      </path>
                    ),
                )}
                <line
                  x1={f.x(station)}
                  x2={f.x(station)}
                  y1={f.top}
                  y2={height - f.bottom}
                  stroke={ROAD_CHART_COLORS.selected}
                  strokeWidth={1.4}
                />
              </g>
              <ChartMeasurementBand measurement={measurement} frame={f} />
            </svg>
            {headerControls && createPortal(options, headerControls)}
          </>
        )
      }}
    </ChartSlot>
  )
}

export function CableChart({
  analysis,
  distance = 0,
  onDistance,
  layout,
  edit,
}: {
  analysis: CableAnalysis
  distance?: number
  onDistance?: (distance: number) => void
  /** Intermediate supports (`cableLayout/overlay.ts`): a found layout replaces the single span. */
  layout?: CableLayoutOverlay
  /** Edits the support layout from the chart (`CableLayoutChartLayer.tsx`). */
  edit?: CableChartEdit
}) {
  // A found support layout, else a solved skyline, replaces the assumed line: the load path is what
  // clears (or hits) the ground.
  const measurement = useChartMeasurement(analysis.samples)
  const multi = layout?.loadPath.length ? layout : null
  const mechanics = !multi && analysis.mechanics?.span ? analysis.mechanics : null
  const points = multi
    ? multi.loadPath.map((p) => ({ x: p.x, ground: p.ground, design: p.z }))
    : analysis.samples.map((s, i) => ({
        x: s.distance,
        ground: s.ground,
        design: mechanics ? mechanics.samples[i].loadPath : s.cable,
      }))
  const emptyRope = multi
    ? multi.emptyRope.map((p) => ({ x: p.x, ground: null, design: p.z }))
    : mechanics
      ? analysis.samples.map((s, i) => ({ x: s.distance, ground: null, design: mechanics.samples[i].emptyRope }))
      : []
  const [low, high] = extent([
    ...points.flatMap((p) => [p.ground, p.design]),
    ...emptyRope.map((p) => p.design),
    ...(layout?.supports.flatMap((s) => [s.ground, s.top]) ?? []),
  ])
  const domain: Domain = [0, Math.max(1, analysis.length), low, high]
  const activeIndex = points.reduce(
    (best, sample, i) => (best < 0 || Math.abs(sample.x - distance) < Math.abs(points[best].x - distance) ? i : best),
    -1,
  )
  const active =
    activeIndex < 0
      ? undefined
      : multi
        ? {
            distance: points[activeIndex].x,
            ground: points[activeIndex].ground,
            cable: points[activeIndex].design,
            clearance:
              finite(points[activeIndex].design) && finite(points[activeIndex].ground)
                ? points[activeIndex].design! - points[activeIndex].ground!
                : null,
          }
        : {
            ...analysis.samples[activeIndex],
            cable: points[activeIndex].design,
            clearance: mechanics
              ? mechanics.samples[activeIndex].loadClearance
              : analysis.samples[activeIndex].clearance,
          }
  const kN = (n: number) => format(n / 1000, 0)
  return (
    <ChartSlot
      measurement={
        !edit
          ? {
              reading: measurement,
              formatEndpoint: (value) => `${fixed(value)} m`,
              slopes: (start, end) => [
                { label: 'Avg ground slope', percent: averageSlopePercent(points, 'ground', start, end) },
              ],
            }
          : undefined
      }
      footer={
        <>
          <AnalysisFigureButton
            build={() =>
              plots.lines('Cable profile', 'Distance (m)', 'Elevation (m)', [
                { name: 'Ground', points: points.map((p) => [p.x, p.ground]) },
                { name: 'Load path', points: points.map((p) => [p.x, p.design] as const) },
                ...(!emptyRope.length
                  ? []
                  : [{ name: 'Empty rope', points: emptyRope.map((p) => [p.x, p.design] as const) }]),
              ])
            }
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Legend
              items={
                multi
                  ? [
                      { label: 'Ground', color: ROAD_CHART_COLORS.ground },
                      { label: 'Loaded carriage path', color: ROAD_CHART_COLORS.design },
                      { label: 'Empty skyline', color: ROAD_CHART_COLORS.mass },
                      { label: 'Supports', color: ROAD_CHART_COLORS.selected },
                    ]
                  : mechanics
                    ? [
                        { label: 'Ground', color: ROAD_CHART_COLORS.ground },
                        { label: 'Loaded carriage path', color: ROAD_CHART_COLORS.design },
                        { label: 'Empty skyline', color: ROAD_CHART_COLORS.mass },
                      ]
                    : [
                        { label: 'Ground', color: ROAD_CHART_COLORS.ground },
                        { label: 'Assumed cable geometry', color: ROAD_CHART_COLORS.design },
                      ]
              }
            />
            <span className="text-2xs" data-testid="road-cable-clearance">
              {multi
                ? multi.summary
                : mechanics
                  ? `Minimum load clearance ${format(mechanics.minLoadClearance)} m${mechanics.complete ? (mechanics.clearanceOk ? '' : ` · below ${format(mechanics.rigging.minClearanceM)} m`) : ' · incomplete terrain'}`
                  : `Minimum clearance ${format(analysis.minClearance)} m${analysis.complete ? '' : ' · incomplete terrain'}`}
            </span>
          </div>
          {multi ? (
            <p className="text-3xs text-muted-foreground" data-testid="road-cable-layout">
              Static multi-span skyline at one pre-tension; carriage path with the load moved along each span. No
              dynamic loads, anchors, trees or equipment ratings.
            </p>
          ) : mechanics?.span ? (
            <p className="text-3xs text-muted-foreground" data-testid="road-cable-mechanics">
              Max tension {kN(mechanics.span.maxTension.tensionN)} kN at the{' '}
              {mechanics.span.maxTension.atSupport === 'near' ? 'start' : 'end'} support (allowable{' '}
              {kN(mechanics.span.allowableN)} kN{mechanics.tensionOk ? '' : ' · exceeded'}) · mid-span sag{' '}
              {format(mechanics.span.midSpan.sagBelowChordM)} m (
              {format((100 * mechanics.span.midSpan.sagBelowChordM) / Math.max(1, analysis.length))}% of span). Static
              single span; no anchors, guylines, carriage or equipment rating.
            </p>
          ) : (
            <p className="text-3xs text-muted-foreground">
              {analysis.mechanics?.error ? `Rope mechanics: ${analysis.mechanics.error} Showing the assumed sag. ` : ''}
              Geometric deflection screen. Cable tension, payload and equipment capacity require a separate design.
            </p>
          )}
          {onDistance && (
            <p className="text-3xs text-muted-foreground">
              Cursor {format(active?.distance)} m · ground {format(active?.ground)} m ·{' '}
              {mechanics ? 'carriage' : 'cable'} {format(active?.cable)} m · clearance {format(active?.clearance)} m.
              Click or drag to inspect the same point on the plan.
            </p>
          )}
          {edit && (
            <p className="text-3xs text-muted-foreground" data-testid="road-cable-edit-hint">
              {edit.edited ? 'Drag a support handle to move it or change its height. ' : ''}Double-click the profile to
              add a support; Shift-drag along it to draw a no-support sector; Escape cancels.
            </p>
          )}
        </>
      }
    >
      {(width, height) => {
        const f = chartFrame(width, height, domain)
        return (
          <svg
            width={width}
            height={height}
            role="group"
            tabIndex={0}
            className="select-none touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={`Cable deflection line and ground profile, with negative-clearance conflicts highlighted. ${edit ? 'Shift-drag draws a no-support sector.' : CHART_MEASURE_HINT}`}
            data-testid="road-cable-chart"
            data-distance={active?.distance ?? distance}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              const value = eventValue(event, event.currentTarget, domain)[0]
              if (!edit && measurement.start(event, value, f)) return
              if (onDistance) {
                event.currentTarget.setPointerCapture(event.pointerId)
                onDistance(value)
              }
            }}
            onPointerMove={(event) => {
              const value = eventValue(event, event.currentTarget, domain)[0]
              if (measurement.move(event, value)) return
              if (event.buttons === 1) onDistance?.(value)
            }}
            onPointerUp={(event) => measurement.end(event)}
            onPointerCancel={() => measurement.cancel()}
            onKeyDown={(event) => {
              if (!measurement.key(event) && onDistance)
                selectWithKeyboard(event, distance, analysis.length, onDistance)
            }}
          >
            <Grid width={width} height={height} domain={domain} xLabel="Horizontal span (m)" yLabel="Elevation (m)" />
            {layout?.sectors.map(([a, b], i) => (
              <rect
                key={`sector-${i}`}
                data-testid="road-cable-sector"
                x={f.x(a)}
                y={f.top}
                width={Math.max(1, f.x(b) - f.x(a))}
                height={Math.max(0, height - f.bottom - f.top)}
                fill={ROAD_CHART_COLORS.cut}
                opacity={0.08}
              >
                <title>{`No supports ${format(a, 0)}–${format(b, 0)} m`}</title>
              </rect>
            ))}
            {differencePolygons(points, f.x, f.y).map((p, i) => (
              <polygon
                key={i}
                points={p.points}
                fill={p.color === ROAD_CHART_COLORS.cut ? ROAD_CHART_COLORS.selected : ROAD_CHART_COLORS.design}
                opacity={p.color === ROAD_CHART_COLORS.cut ? 0.35 : 0.1}
              />
            ))}
            <path
              d={linePath(points, 'ground', f.x, f.y)}
              stroke={ROAD_CHART_COLORS.ground}
              strokeWidth={1.8}
              fill="none"
            />
            {(mechanics || multi) && (
              <path
                d={linePath(emptyRope, 'design', f.x, f.y)}
                stroke={ROAD_CHART_COLORS.mass}
                strokeWidth={1.4}
                strokeDasharray="5 3"
                fill="none"
              />
            )}
            <path
              d={linePath(points, 'design', f.x, f.y)}
              stroke={ROAD_CHART_COLORS.design}
              strokeWidth={2.3}
              fill="none"
            />
            {layout?.supports.map((s, i) => (
              <g key={`support-${i}`} data-testid="road-cable-support" data-kind={s.kind}>
                <title>{`${s.kind === 'anchor' ? 'Anchor' : s.kind === 'ground-anchor' ? 'Ground anchor' : s.kind === 'yarder' ? 'Yarder' : /^\d+$/.test(s.label) ? `Support ${s.label}` : s.label === 'S' ? 'Start support' : 'End support'} at ${format(s.x, 0)} m, ${format(s.top - s.ground)} m high`}</title>
                <line
                  x1={f.x(s.x)}
                  x2={f.x(s.x)}
                  y1={f.y(s.ground)}
                  y2={f.y(s.top)}
                  stroke={ROAD_CHART_COLORS.selected}
                  strokeWidth={s.kind === 'anchor' || s.kind === 'ground-anchor' ? 1 : 3}
                />
                {s.kind !== 'anchor' && s.kind !== 'ground-anchor' && (
                  <text x={f.x(s.x)} y={f.y(s.top) - 4} textAnchor="middle" fontSize="9" fill="hsl(var(--foreground))">
                    {s.label}
                  </text>
                )}
              </g>
            ))}
            {layout?.fixed.map((p, i) => (
              <path
                key={`fixed-${i}`}
                data-testid="road-cable-fixed-support"
                d={`M${f.x(p.x) - 4},${f.top} L${f.x(p.x) + 4},${f.top} L${f.x(p.x)},${f.top + 7} z`}
                fill={ROAD_CHART_COLORS.selected}
              >
                <title>{`Fixed support at ${format(p.x, 0)} m${p.heightM === undefined ? '' : `, ${format(p.heightM)} m high`}`}</title>
              </path>
            ))}
            {layout?.peaks.map((x, i) => (
              <line
                key={`peak-${i}`}
                x1={f.x(x)}
                x2={f.x(x)}
                y1={height - f.bottom}
                y2={height - f.bottom - 5}
                stroke={ROAD_CHART_COLORS.ground}
                strokeWidth={1.5}
              >
                <title>{`Convexity peak (support candidate) at ${format(x, 0)} m`}</title>
              </line>
            ))}
            {!multi &&
              [points[0], points[points.length - 1]]
                .filter((p): p is Point => Boolean(p))
                .map((p, i) =>
                  finite(p.ground) && finite(p.design) ? (
                    <line
                      key={i}
                      x1={f.x(p.x)}
                      x2={f.x(p.x)}
                      y1={f.y(p.ground)}
                      y2={f.y(p.design)}
                      stroke={ROAD_CHART_COLORS.design}
                      strokeWidth={3}
                    />
                  ) : null,
                )}
            {onDistance && active && (
              <g pointerEvents="none">
                <line
                  x1={f.x(active.distance)}
                  x2={f.x(active.distance)}
                  y1={f.top}
                  y2={height - f.bottom}
                  stroke={ROAD_CHART_COLORS.selected}
                  strokeWidth={1.4}
                />
                {finite(active.cable) && (
                  <circle cx={f.x(active.distance)} cy={f.y(active.cable)} r={4} fill={ROAD_CHART_COLORS.selected} />
                )}
              </g>
            )}
            {layout && (
              <CableLayoutChartLayer
                layout={layout}
                edit={edit}
                frame={f}
                domain={domain}
                height={height}
                onDistance={onDistance}
              />
            )}
            {!edit && <ChartMeasurementBand measurement={measurement} frame={f} />}
          </svg>
        )
      }}
    </ChartSlot>
  )
}

/** A left / right batter readout with each side whose batter comes from the ground material named so. */
function groundSide(template: RoadTemplate, which: 'cut' | 'fill', text: string): string {
  const parts = text.split(' / ')
  if (parts.length !== 2) return text
  return (['left', 'right'] as const)
    .map((s, k) => (batterSource(template, s, which) === 'material' ? 'ground' : parts[k]))
    .join(' / ')
}

/**
 * RoadEng's direction arrows on a mass-haul diagram: one per run of the curve on one side of zero,
 * at the run's peak and half its height, pointing up-station above zero and down-station below.
 */
function HaulDirectionArrows({
  line,
  frame,
  minPeakM3,
}: {
  line: readonly (readonly [number, number])[]
  frame: ReturnType<typeof chartFrame>
  minPeakM3: number
}) {
  const runs = useMemo(() => haulDirectionRuns(line, minPeakM3), [line, minPeakM3])
  return (
    <g data-testid="road-mass-haul-arrows" pointerEvents="none">
      {runs.map((run) => {
        const width = frame.x(run.end) - frame.x(run.start)
        const length = Math.min(56, width * 0.5)
        if (length < 14) return null
        const cx = clamp(frame.x(run.peakChainage), frame.x(run.start) + length / 2, frame.x(run.end) - length / 2)
        const y = frame.y(run.peakM3 / 2)
        const tail = cx - (run.sign * length) / 2,
          tip = cx + (run.sign * length) / 2
        return (
          <g key={run.start} data-direction={run.sign > 0 ? 'up-station' : 'down-station'}>
            <line x1={tail} x2={tip - run.sign * 5} y1={y} y2={y} stroke="hsl(var(--foreground))" strokeWidth={1.4} />
            <path
              d={`M${tip},${y} L${tip - run.sign * 7},${y - 4} L${tip - run.sign * 7},${y + 4} z`}
              fill="hsl(var(--foreground))"
            />
          </g>
        )
      })}
    </g>
  )
}

/** Height of one lane of the haul diagram, and the most a band's thickness takes of it. */
const HAUL_LANE_PX = 11
const HAUL_BAND_MAX_PX = 8

/**
 * The haul diagram under the mass-haul chart (RoadEng's Opti-Haul diagram): each movement the
 * allocation made, from where it is dug to where it is placed, in the row of its haul class, as thick
 * as its volume, with borrow and waste sites marked at their road stations. It reads the movements
 * only (`haulDiagram.ts`), on the mass chart's own station scale.
 */
function HaulDiagramStrip({
  movements,
  materials,
  domain,
  station,
  onStation,
}: {
  movements: readonly HaulMovement[]
  materials?: readonly { id: string; name: string }[]
  domain: Domain
  station: number
  onStation: (chainage: number) => void
}) {
  const id = useId().replace(/:/g, '')
  const [open, setOpen] = useState(true)
  const [material, setMaterial] = useState<string>('all')
  const minLengthM = (domain[1] - domain[0]) / 120
  const all = useMemo(() => haulDiagram(movements, { minLengthM }), [movements, minLengthM])
  const materialId = material === 'all' ? undefined : material === 'none' ? null : material
  const diagram = useMemo(
    () => (materialId === undefined ? all : haulDiagram(movements, { materialId, minLengthM })),
    [all, movements, materialId, minLengthM],
  )
  const materialName = (value: string | null) =>
    value === null ? 'No material named' : (materials?.find((m) => m.id === value)?.name ?? value)
  const pitsPx = diagram.pits.length ? 14 : 0
  const rowTops: number[] = []
  let height = 4 + pitsPx
  for (const row of diagram.rows) {
    rowTops.push(height)
    height += row.lanes * HAUL_LANE_PX + 6
  }
  height += 2
  return (
    <div className="-mx-3 border-t" data-testid="road-haul-diagram">
      <div className="flex items-center justify-between gap-2 px-3 py-1 text-3xs text-muted-foreground">
        <button
          className="flex-1 text-left hover:text-foreground"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          Haul diagram · {movements.length} movement{movements.length === 1 ? '' : 's'}
        </button>
        {open && all.materials.length > 1 && (
          <RoadSelect
            ariaLabel="Haul diagram material"
            value={material}
            onValueChange={setMaterial}
            className="h-6 w-40 text-3xs"
            options={[
              { value: 'all', label: 'All materials' },
              ...all.materials.map((m) => ({ value: m ?? 'none', label: materialName(m) })),
            ]}
          />
        )}
        <button className="hover:text-foreground" aria-hidden tabIndex={-1} onClick={() => setOpen((v) => !v)}>
          {open ? 'Hide −' : 'Show +'}
        </button>
      </div>
      {open && (
        <div className="px-3 pb-1">
          {diagram.rows.length === 0 ? (
            <p className="text-3xs text-muted-foreground">No movement of this material.</p>
          ) : (
            <SizedChart height={height}>
              {(width) => {
                const f = chartFrame(width, height, domain, 0, 0)
                return (
                  <svg
                    width={width}
                    height={height}
                    role="group"
                    aria-label="Haul diagram: each movement from source to destination by haul class, as thick as its volume. Select a band for its source station."
                  >
                    <defs>
                      <clipPath id={`haul-${id}`}>
                        <rect x={f.left} y={0} width={f.plotWidth} height={height} />
                      </clipPath>
                    </defs>
                    {diagram.rows.map((row, r) => (
                      <g key={row.key} data-haul-row={row.key}>
                        <rect
                          x={f.left}
                          y={rowTops[r]}
                          width={f.plotWidth}
                          height={row.lanes * HAUL_LANE_PX + 4}
                          fill="hsl(var(--muted))"
                          opacity={0.45}
                        />
                        <text
                          x={f.left - 4}
                          y={rowTops[r] + (row.lanes * HAUL_LANE_PX + 4) / 2 + 3}
                          textAnchor="end"
                          fontSize="9"
                          fill="hsl(var(--muted-foreground))"
                        >
                          {row.label}
                        </text>
                      </g>
                    ))}
                    <g clipPath={`url(#haul-${id})`}>
                      {diagram.pits.map((pit) => {
                        const x = f.x(pit.chainage)
                        return (
                          <path
                            key={`${pit.kind}-${pit.siteId}`}
                            data-haul-pit={pit.kind}
                            d={pit.kind === 'borrow' ? `M${x},4 A5,5 0 0 1 ${x},14 z` : `M${x},4 A5,5 0 0 0 ${x},14 z`}
                            fill={pit.kind === 'borrow' ? 'hsl(var(--foreground))' : 'none'}
                            stroke="hsl(var(--foreground))"
                            strokeWidth={1.2}
                          >
                            <title>{`${pit.kind === 'borrow' ? 'Borrow' : 'Waste'} site at ${formatRoadStation(pit.chainage)}`}</title>
                          </path>
                        )
                      })}
                      {diagram.rows.map((row, r) =>
                        row.bands.map((band) => {
                          const color = HAUL_DIAGRAM_COLORS[row.key]
                          const x0 = f.x(band.start),
                            x1 = f.x(band.end)
                          const mid = rowTops[r] + 2 + band.lane * HAUL_LANE_PX + HAUL_LANE_PX / 2
                          const half = (2 + band.weight * (HAUL_BAND_MAX_PX - 2)) / 2
                          const tip = band.direction > 0 ? x1 : x0
                          const head = Math.min(6, (x1 - x0) / 2)
                          const m = band.movement
                          return (
                            <g
                              key={m.id}
                              data-haul-band={m.id}
                              className="cursor-pointer"
                              onClick={() => onStation(m.fromChainage)}
                            >
                              <title>
                                {`${HAUL_CLASS_LABELS[m.category]} · ${m.kind === 'cut-to-fill' ? 'cut to fill' : m.disposalMethod === 'sidecast' ? 'sidecast' : m.kind}${m.materialId !== null || materials?.length ? ` · ${materialName(m.materialId)}` : ''}: ${format(m.transportedVolumeM3, 0)} ${m.volumeBasis} m³ from ${formatRoadStation(m.fromChainage)} to ${formatRoadStation(m.toChainage)}, ${format(m.distanceM, 0)} m`}
                              </title>
                              <path
                                d={
                                  band.direction > 0
                                    ? `M${x0},${mid - half} L${tip - head},${mid - half} L${tip},${mid} L${tip - head},${mid + half} L${x0},${mid + half} z`
                                    : `M${x1},${mid - half} L${tip + head},${mid - half} L${tip},${mid} L${tip + head},${mid + half} L${x1},${mid + half} z`
                                }
                                fill={color}
                                fillOpacity={0.55}
                                stroke={color}
                                strokeWidth={0.8}
                              />
                            </g>
                          )
                        }),
                      )}
                      <line
                        x1={f.x(station)}
                        x2={f.x(station)}
                        y1={0}
                        y2={height}
                        stroke={ROAD_CHART_COLORS.selected}
                        strokeWidth={1}
                        pointerEvents="none"
                      />
                    </g>
                  </svg>
                )
              }}
            </SizedChart>
          )}
          <p className="mt-0.5 flex flex-wrap gap-x-3 text-3xs text-muted-foreground">
            {diagram.rows.map((row) => (
              <span key={row.key}>
                {row.label}: {row.compactedM3 > 0 && `${format(row.compactedM3, 0)} compacted m³`}
                {row.compactedM3 > 0 && row.bankM3 > 0 && ' + '}
                {row.bankM3 > 0 && `${format(row.bankM3, 0)} bank m³`}
              </span>
            ))}
            {diagram.pits.length > 0 && <span>◗ borrow site · ◖ waste site</span>}
            {diagram.folded > 0 && <span>{diagram.folded} overlapping bands share a row's last lane</span>}
          </p>
        </div>
      )}
    </div>
  )
}

/**
 * The mass-haul chart's readouts on one line under its key: a quiet label and its value, wrapping on a
 * narrow pane. A `warning` reads amber; a `note` follows its value in the muted colour.
 */
function MassReadouts({
  items,
}: {
  items: { label: string; value: string; note?: string; tone?: 'warning' | 'success'; testId?: string }[]
}) {
  return (
    <dl className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 text-2xs" aria-label="Mass balance readouts">
      {items.map((item) => (
        <div key={item.label} className="inline-flex items-baseline gap-1" data-testid={item.testId}>
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd
            className={`font-medium tabular-nums ${item.tone === 'warning' ? 'text-warning' : item.tone === 'success' ? 'text-success' : 'text-foreground'}`}
          >
            {item.value}
            {item.note && <span className="ml-1 font-normal text-muted-foreground">· {item.note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}
