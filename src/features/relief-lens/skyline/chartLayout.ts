/**
 * Where everything goes on the skyline chart: its bearing and altitude scales, the ground and
 * skyline paths, and the peaks' labels. No React or DOM, so the phone app can draw the same chart.
 */
import type { PeakSight, Skyline } from '@pgmaps/geo-toolkit/terrain/skyline'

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
  const middle = startBearing + spanDegrees / 2
  const x = (bearing: number) => {
    const offset = turn(bearing - middle + 180) - 180
    // A full circle starts at its left edge, not half a turn behind it.
    const placed = spanDegrees >= 360 && offset >= 180 ? offset - 360 : offset
    return left + (placed + spanDegrees / 2) * perDegree
  }
  const y = (altitude: number) => bottom - ((altitude - minAltitude) / (maxAltitude - minAltitude)) * (bottom - top)
  return {
    ...options,
    x,
    y,
    bearingAt: (pixel) => turn(startBearing + (pixel - left) / perDegree),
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

/** Round steps for an axis: about `count` of them between two values. */
export function axisTicks(low: number, high: number, count: number): number[] {
  const rough = (high - low) / Math.max(1, count)
  const unit = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map((times) => times * unit).find((each) => each >= rough) ?? 10 * unit
  const ticks: number[] = []
  for (let i = Math.ceil(low / step); i * step <= high + 1e-9; i++) ticks.push(Number((i * step).toFixed(6)))
  return ticks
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

export interface SkylinePaths {
  /** Ground under the skyline, one area per distance band. */
  ground: string[]
  /** The skyline where it is certain, and where it is not. */
  certain: string
  uncertain: string
  /** Stretches of the axis where the skyline is not certain, in pixels. */
  uncertainSpans: [from: number, to: number][]
}

/** The skyline as paths across the plot, half a bearing beyond its edges. */
export function skylinePaths(skyline: Skyline, scales: SkylineChartScales): SkylinePaths {
  const { count, altitude, distance, flags } = skyline
  const step = 360 / count
  const perDegree = (scales.right - scales.left) / scales.spanDegrees
  const first = Math.floor(scales.startBearing / step),
    last = Math.ceil((scales.startBearing + scales.spanDegrees) / step)
  const pixel = (i: number) => scales.left + (i * step - scales.startBearing) * perDegree
  const floor = scales.bottom.toFixed(1)
  const ground = DISTANCE_BANDS.map(() => '')
  const uncertainSpans: [number, number][] = []
  let certain = '',
    uncertain = '',
    lastBand = -1,
    lastSure: boolean | null = null
  for (let i = first; i < last; i++) {
    const a = ((i % count) + count) % count,
      b = (a + 1) % count
    if (altitude[a] !== altitude[a] || altitude[b] !== altitude[b]) {
      if (lastBand >= 0) ground[lastBand] += `V${floor}Z`
      lastBand = -1
      lastSure = null
      uncertainSpans.push([pixel(i), pixel(i + 1)])
      continue
    }
    const from = `${pixel(i).toFixed(1)} ${scales.y(altitude[a]).toFixed(1)}`,
      to = `L${pixel(i + 1).toFixed(1)} ${scales.y(altitude[b]).toFixed(1)}`
    const band = bandOf(distance[a])
    if (band !== lastBand) {
      if (lastBand >= 0) ground[lastBand] += `V${floor}Z`
      ground[band] += `M${pixel(i).toFixed(1)} ${floor}L${from}`
      lastBand = band
    }
    ground[band] += to
    const sure = flags[a] === 0 && flags[b] === 0
    const lead = sure === lastSure ? to : `M${from}${to}`
    if (sure) certain += lead
    else {
      uncertain += lead
      uncertainSpans.push([pixel(i), pixel(i + 1)])
    }
    lastSure = sure
  }
  if (lastBand >= 0) ground[lastBand] += `V${floor}Z`
  // Joined up, and never thinner than a mark one can see.
  const joined: [number, number][] = []
  for (const [from, to] of uncertainSpans) {
    const previous = joined[joined.length - 1]
    if (previous && from - previous[1] < 1.5) previous[1] = to
    else joined.push([from, Math.max(to, from + 2)])
  }
  return { ground, certain, uncertain, uncertainSpans: joined }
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
  { measure, rowHeight = 13, top = 0 }: { measure: (text: string) => number; rowHeight?: number; top?: number },
): { labels: PeakLabel[]; dropped: PeakSight[] } {
  const { left, right } = scales
  const shown = sights
    .filter((sight) => sight.status !== 'hidden')
    .map((sight) => ({ sight, x: scales.x(sight.bearing), y: scales.y(sight.altitude) }))
    .filter(({ x }) => x >= left && x <= right)
    .sort(
      (a, b) =>
        Number(a.sight.status === 'borderline') - Number(b.sight.status === 'borderline') ||
        b.sight.altitude - a.sight.altitude,
    )
  const labels: PeakLabel[] = [],
    dropped: PeakSight[] = []
  const placed: { left: number; right: number; top: number; bottom: number }[] = []
  for (const { sight, x, y } of shown) {
    const textWidth = measure(sight.peak.name)
    const room = right - left - textWidth
    if (room < 0) {
      dropped.push(sight)
      continue
    }
    // Centred over the peak, or to one side of it; the lowest place found is used.
    let spot: PeakLabel | null = null
    for (const lean of [0.5, 0.12, 0.88]) {
      const textX = Math.min(right - textWidth, Math.max(left, x - textWidth * lean))
      const textY = lowestClear(textX, textWidth, sight, x, y)
      if (textY !== null && (!spot || textY > spot.textY + rowHeight / 2))
        spot = { sight, x, y, textX, textY, textWidth }
    }
    if (spot) {
      labels.push(spot)
      placed.push(boxOf(spot.textX, spot.textY, textWidth))
    } else dropped.push(sight)
  }
  return { labels, dropped }

  function boxOf(textX: number, textY: number, textWidth: number) {
    return { left: textX - 4, right: textX + textWidth + 4, top: textY - rowHeight + 3, bottom: textY + 3 }
  }

  function lowestClear(textX: number, textWidth: number, sight: PeakSight, x: number, y: number): number | null {
    // Start above the highest ground the label spans.
    let ceiling = y - 7
    for (let px = textX; px <= textX + textWidth; px += 4) {
      const altitude = skyline.altitude[Math.round((scales.bearingAt(px) / 360) * skyline.count) % skyline.count]
      if (altitude === altitude) ceiling = Math.min(ceiling, scales.y(altitude) - 4)
    }
    for (let textY = ceiling; textY - rowHeight + 3 >= top; textY -= 3) {
      const box = boxOf(textX, textY, textWidth)
      const clear =
        placed.every(
          (other) =>
            box.right <= other.left || box.left >= other.right || box.bottom <= other.top || box.top >= other.bottom,
        ) &&
        shown.every(
          (other) =>
            other.sight === sight ||
            other.x < box.left - 2 ||
            other.x > box.right + 2 ||
            other.y < box.top - 3 ||
            other.y > box.bottom + 3,
        ) &&
        // Nor across another label's leader, nor its own leader across a label.
        labels.every(
          (other) => other.x < box.left || other.x > box.right || box.bottom <= other.textY || box.top >= other.y,
        ) &&
        placed.every((other) => x < other.left || x > other.right || other.bottom <= box.top || other.top >= y)
      if (clear) return textY
    }
    return null
  }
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
