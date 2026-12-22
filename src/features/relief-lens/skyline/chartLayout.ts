/**
 * Where everything goes on the skyline chart: its bearing and altitude scales, the ground and
 * skyline paths, and the peaks' labels. No React or DOM, so the phone app can draw the same chart.
 */
import type { PeakSight, Skyline } from '@pgmaps/geo-toolkit/terrain/skyline'
import { placeLabels, sectionFrame, wrapFrame, type Layer, type LayerPoint } from '@/lib/sectionLayout'

export interface SkylineChartScales {
  /** The plot inside its axes, in pixels. */
  left: number
  right: number
  top: number
  bottom: number
  /** True bearing at the left edge, and how many degrees the plot shows. */
  startBearing: number
  spanDegrees: number
  /** Altitudes at the bottom and top of the plot, degrees. */
  minAltitude: number
  maxAltitude: number
  /** Pixel of a true bearing: the copy nearest the middle of the plot, which may lie outside it. */
  x(bearing: number): number
  /** Pixel of an altitude in degrees above the horizontal. */
  y(altitude: number): number
  /** The true bearing under a pixel. */
  bearingAt(x: number): number
  /** An SVG path through points in order (a Sun or star track), broken where it goes round the back. */
  path(points: readonly { bearing: number; altitude: number }[]): string
}

const turn = (degrees: number) => ((degrees % 360) + 360) % 360

export function skylineChartScales(options: {
  left: number
  right: number
  top: number
  bottom: number
  startBearing: number
  spanDegrees: number
  minAltitude: number
  maxAltitude: number
}): SkylineChartScales {
  const { left, right, top, bottom, startBearing, spanDegrees, minAltitude, maxAltitude } = options
  const perDegree = (right - left) / spanDegrees
  const { x, y, invertX } = wrapFrame(
    sectionFrame(
      { width: right, height: bottom },
      [startBearing, startBearing + spanDegrees],
      [minAltitude, maxAltitude],
      { left, top, right: 0, bottom: 0 },
    ),
    360,
  )
  return {
    ...options,
    x,
    y,
    bearingAt: invertX,
    path(points) {
      let out = '',
        last: number | null = null
      for (const point of points) {
        const at = x(point.bearing),
          level = y(point.altitude)
        if (!Number.isFinite(at) || !Number.isFinite(level)) {
          last = null
          continue
        }
        const joined = last !== null && Math.abs(at - last) < 180 * perDegree
        out += `${joined ? 'L' : 'M'}${at.toFixed(1)} ${level.toFixed(1)}`
        last = at
      }
      return out
    },
  }
}

/** Altitudes to show: the skyline and the peaks seen over it, a little sky, and whatever else is asked for. */
export function skylineAltitudeRange(
  skyline: Skyline,
  peaks: readonly PeakSight[],
  include: readonly [number, number] | undefined,
): [min: number, max: number] {
  let low = 0,
    high = 0
  for (const value of skyline.altitude)
    if (value === value) {
      low = Math.min(low, value)
      high = Math.max(high, value)
    }
  for (const peak of peaks) if (peak.status !== 'hidden') high = Math.max(high, peak.altitude)
  if (include) {
    low = Math.min(low, include[0])
    high = Math.max(high, include[1])
  }
  // At least two degrees, or a plain's skyline becomes a mountain range.
  const span = Math.max(2, high - low)
  return [low - span * 0.08, Math.max(high, low + span) + span * 0.04]
}

/** Bearings to name along the axis, multiples that leave `minGap` pixels between them. */
export function bearingTicks(scales: SkylineChartScales, minGap = 34): { bearing: number; x: number }[] {
  const perDegree = (scales.right - scales.left) / scales.spanDegrees
  const step = [5, 10, 15, 30, 45, 90].find((each) => each * perDegree >= minGap) ?? 90
  const ticks: { bearing: number; x: number }[] = []
  for (
    let b = Math.ceil(scales.startBearing / step - 1e-9) * step;
    b <= scales.startBearing + scales.spanDegrees + 1e-9;
    b += step
  )
    ticks.push({ bearing: turn(b), x: scales.left + (b - scales.startBearing) * perDegree })
  return ticks
}

/** Skyline distances told apart by the ground's tone: nearer ridges are drawn darker, as haze has them. */
export const DISTANCE_BANDS = [
  { upToMeters: 2000, label: 'under 2 km' },
  { upToMeters: 10_000, label: '2–10 km' },
  { upToMeters: 40_000, label: '10–40 km' },
  { upToMeters: Infinity, label: 'over 40 km' },
] as const

const bandOf = (meters: number) => DISTANCE_BANDS.findIndex((band) => meters < band.upToMeters)

/** Ground tones by distance band, near to far: one hue thinning out, over the card. */
export const BAND_OPACITY = [0.62, 0.44, 0.28, 0.16]

export interface SkylineDrawing {
  /** Ground under the skyline, one area per distance band, then the skyline where it is certain and where it is not. */
  layers: Layer[]
  /** Stretches of the axis where the skyline is not certain, in degrees on from the view's own start. */
  uncertain: [from: number, to: number][]
}

/** The skyline between two bearings, which may run past north either way. */
export function skylineLayers(skyline: Skyline, from: number, to: number): SkylineDrawing {
  const { count, altitude, distance, flags } = skyline
  const step = 360 / count
  const ground: LayerPoint[][] = DISTANCE_BANDS.map(() => [])
  const lines: [certain: LayerPoint[], uncertain: LayerPoint[]] = [[], []]
  const uncertain: [number, number][] = []
  let band = -1,
    sure = -1
  const doubt = (i: number) => {
    const previous = uncertain[uncertain.length - 1]
    if (previous && i * step - previous[1] < step / 2) previous[1] = (i + 1) * step
    else uncertain.push([i * step, (i + 1) * step])
  }
  const stop = (x: number) => {
    if (band >= 0) ground[band].push({ x, y: null })
    if (sure >= 0) lines[sure].push({ x, y: null })
  }
  for (let i = Math.floor(from / step), last = Math.ceil(to / step); i < last; i++) {
    const a = ((i % count) + count) % count,
      b = (a + 1) % count
    const start = { x: i * step, y: altitude[a] },
      end = { x: (i + 1) * step, y: altitude[b] }
    if (altitude[a] !== altitude[a] || altitude[b] !== altitude[b]) {
      stop(start.x)
      band = sure = -1
      doubt(i)
      continue
    }
    const nextBand = bandOf(distance[a]),
      nextSure = flags[a] === 0 && flags[b] === 0 ? 0 : 1
    if (nextBand !== band) {
      if (band >= 0) ground[band].push({ x: start.x, y: null })
      ground[(band = nextBand)].push(start)
    }
    if (nextSure !== sure) {
      if (sure >= 0) lines[sure].push({ x: start.x, y: null })
      lines[(sure = nextSure)].push(start)
    }
    ground[band].push(end)
    lines[sure].push(end)
    if (sure === 1) doubt(i)
  }
  return {
    layers: [
      ...ground.map(
        (points, i): Layer => ({
          kind: 'area',
          color: 'hsl(var(--muted-foreground))',
          opacity: BAND_OPACITY[i],
          points,
        }),
      ),
      { kind: 'line', color: 'hsl(var(--foreground))', size: 1.75, points: lines[0] },
      { kind: 'line', color: 'hsl(var(--warning))', size: 2.25, dash: [4, 2], points: lines[1] },
    ],
    uncertain,
  }
}

export interface PeakLabel {
  sight: PeakSight
  /** The peak's own point. */
  x: number
  y: number
  /** The label's left edge and baseline. */
  textX: number
  textY: number
  textWidth: number
}

/**
 * Labels for the peaks that can be seen, none over another, over another peak's point or over the
 * skyline. Each stands above its peak, moving up while it is in the way; one with no room is left
 * out (`dropped`) and still read by pointing at its bearing. Higher peaks choose first.
 */
export function placePeakLabels(
  sights: readonly PeakSight[],
  skyline: Skyline,
  scales: SkylineChartScales,
  { measure, rowHeight, top }: { measure: (text: string) => number; rowHeight?: number; top?: number },
): { labels: PeakLabel[]; dropped: PeakSight[] } {
  const { left, right } = scales
  const shown = sights
    .filter((sight) => sight.status !== 'hidden')
    .map((sight) => ({
      item: sight,
      x: scales.x(sight.bearing),
      y: scales.y(sight.altitude),
      width: measure(sight.peak.name),
    }))
    .filter(({ x }) => x >= left && x <= right)
    .sort(
      (a, b) =>
        Number(a.item.status === 'borderline') - Number(b.item.status === 'borderline') ||
        b.item.altitude - a.item.altitude,
    )
  const { labels, dropped } = placeLabels(shown, {
    left,
    right,
    top,
    rowHeight,
    ceiling: (px) =>
      scales.y(skyline.altitude[Math.round((scales.bearingAt(px) / 360) * skyline.count) % skyline.count]),
  })
  return { labels: labels.map(({ item, width, ...at }) => ({ ...at, sight: item, textWidth: width })), dropped }
}

/** The seen peak a reader means at a bearing: the nearest within `reachDegrees`, the higher of two as near. */
export function peakAtBearing(sights: readonly PeakSight[], bearing: number, reachDegrees: number): PeakSight | null {
  let best: PeakSight | null = null,
    bestScore = Infinity
  for (const sight of sights) {
    if (sight.status === 'hidden') continue
    const off = Math.abs(turn(sight.bearing - bearing + 180) - 180)
    const score = off - Math.min(reachDegrees / 2, sight.altitude / 100)
    if (off <= reachDegrees && score < bestScore) {
      best = sight
      bestScore = score
    }
  }
  return best
}
