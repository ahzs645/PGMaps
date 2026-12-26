/**
 * A heatmap's colour is the sum of its points' kernels. A fixed strength that suits a few hundred
 * points sends thousands in one city past the top of the ramp, and the map becomes one flat colour.
 * This lowers the strength at each zoom until only the busiest places reach the top colour. It never
 * raises it: a sparse map stays as faint as its own settings make it.
 */
export type Stops = readonly (readonly [zoom: number, value: number])[]
export type Density = {
  intensityStops: Stops
  radiusStops: Stops
  opacity: number | Stops
  colorRamp: readonly (readonly [density: number, color: string])[]
}
export type WeightStops = readonly number[]

/** MapLibre's own kernel (`heatmap.fragment.glsl`): the radius is three standard deviations. */
const GAUSS = 0.3989422804014327
/** Below this MapLibre cuts a point's kernel short, which shows as hard edges. */
const FAINTEST = 0.004
/** The share of occupied places that stay under the top colour. */
const BUSIEST = 0.95
const ZOOMS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]
const MOST_POINTS = 8000
const MOST_PLACES = 1500

/** A value between stops, as MapLibre's linear `interpolate` reads it. */
export function atStop(stops: Stops, at: number) {
  if (at <= stops[0][0]) return stops[0][1]
  for (let i = 1; i < stops.length; i++) {
    const [low, from] = stops[i - 1]
    const [high, to] = stops[i]
    if (at <= high) return from + ((to - from) * (at - low)) / (high - low)
  }
  return stops[stops.length - 1][1]
}

/** Flat `[value, weight, value, weight …]` stops, for the count a point carries. */
export function stopWeight(stops: WeightStops, value: number) {
  const pairs = Array.from({ length: stops.length / 2 }, (_, i) => [stops[i * 2], stops[i * 2 + 1]] as const)
  return atStop(pairs, value)
}

type Located = { x: number; y: number; weight: number }
function located(data: GeoJSON.FeatureCollection, weightOf: (weight: unknown) => number): Located[] {
  const step = Math.max(1, Math.ceil(data.features.length / MOST_POINTS))
  const points: Located[] = []
  for (let i = 0; i < data.features.length; i += step) {
    const { geometry, properties } = data.features[i]
    if (geometry?.type !== 'Point') continue
    const [longitude, latitude] = geometry.coordinates
    // A sampled point stands for its neighbours in the list.
    const weight = weightOf(properties?.weight) * step
    if (!(weight > 0) || !Number.isFinite(longitude) || !(Math.abs(latitude) < 86)) continue
    const sin = Math.sin((latitude * Math.PI) / 180)
    points.push({
      x: (longitude / 360 + 0.5) * 512,
      y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * 512,
      weight,
    })
  }
  return points
}

/** The density nearly every occupied place stays under at one zoom, before any strength is applied. */
function busy(points: readonly Located[], zoom: number, radius: number) {
  const size = radius / 2
  const scale = 2 ** zoom / size
  const columns = Math.ceil(512 * scale) + 8
  const cells = new Map<number, number>()
  for (const { x, y, weight } of points) {
    const key = Math.floor(y * scale) * columns + Math.floor(x * scale)
    cells.set(key, (cells.get(key) ?? 0) + weight)
  }
  const keys = [...cells.keys()]
  const step = Math.max(1, Math.ceil(keys.length / MOST_PLACES))
  const found: number[] = []
  for (let i = 0; i < keys.length; i += step) {
    let sum = 0
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const weight = cells.get(keys[i] + dy * columns + dx)
        // Half a radius a cell: -4.5 · (d / radius)².
        if (weight) sum += weight * Math.exp(-1.125 * (dx * dx + dy * dy))
      }
    found.push(sum)
  }
  found.sort((a, b) => a - b)
  return found.length ? found[Math.floor((found.length - 1) * BUSIEST)] * GAUSS : 0
}

/** The same heatmap with a strength for each zoom that suits these points. */
export function balanceDensity<T extends Density>(
  density: T,
  data: GeoJSON.FeatureCollection,
  weightOf: (weight: unknown) => number = () => 1,
): Omit<T, 'intensityStops'> & { intensityStops: Stops } {
  const points = located(data, weightOf)
  if (!points.length) return density
  return {
    ...density,
    intensityStops: ZOOMS.map((zoom) => {
      const own = atStop(density.intensityStops, zoom)
      const most = busy(points, zoom, atStop(density.radiusStops, zoom))
      return [zoom, most * own > 1 ? Math.max(FAINTEST, 1 / most) : own] as const
    }),
  }
}
