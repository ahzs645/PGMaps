/**
 * Open-Meteo's elevation API: the request for a list of points and the reading of its answer. The
 * Mini map's trail terrain (`src/lib/mapApps/trailTerrain.ts`) and the route tools' Open-Meteo
 * sampler (`elevation.ts`) both ask through here, so there is one way to ask it.
 *
 * Open-Meteo answers from the Copernicus GLO-90 model (90 m), at most 100 points a call, free for
 * non-commercial use with credit (CC BY 4.0). https://open-meteo.com/en/docs/elevation-api
 *
 * DOM-free and Hermes-safe; the caller does the fetch.
 */

export const OPEN_METEO_ELEVATION_URL = 'https://api.open-meteo.com/v1/elevation'
/** Points Open-Meteo accepts in one call. */
export const OPEN_METEO_MAX_POINTS = 100
/** The credit Open-Meteo asks for (CC BY 4.0), with its link. */
export const OPEN_METEO_CREDIT = {
  text: 'Elevation data by Open-Meteo (CC BY 4.0), from the Copernicus GLO-90 model',
  url: 'https://open-meteo.com/',
} as const
/** The model's ground spacing, for a sampler's `resolutionMetres`. */
export const OPEN_METEO_RESOLUTION_METRES = 90

/** Heights outside this range are not ground: the answer is broken or the point is off the model. */
const LOWEST = -500
const HIGHEST = 9000

/** The request for up to `OPEN_METEO_MAX_POINTS` `[longitude, latitude]` points, to four decimals (~10 m). */
export function openMeteoElevationUrl(points: readonly (readonly number[])[]): string {
  if (points.length > OPEN_METEO_MAX_POINTS)
    throw new RangeError(`Open-Meteo takes at most ${OPEN_METEO_MAX_POINTS} points a call`)
  const axis = (index: number) => points.map((p) => p[index].toFixed(4)).join(',')
  return `${OPEN_METEO_ELEVATION_URL}?latitude=${axis(1)}&longitude=${axis(0)}`
}

/**
 * The heights in an answer for `count` points. Strict (the trail terrain's reading) throws unless
 * every height is there and plausible; lenient keeps the count and gives NaN for a height that is
 * missing or implausible, so one bad point leaves a gap in a route's profile rather than losing it.
 */
export function openMeteoElevations(response: unknown, count: number, strict = true): number[] {
  const heights = (response as { elevation?: unknown } | null)?.elevation
  if (!Array.isArray(heights) || heights.length !== count) throw Error('Incomplete elevation data.')
  const valid = (z: unknown): z is number => typeof z === 'number' && Number.isFinite(z) && z >= LOWEST && z <= HIGHEST
  if (strict) {
    if (count < 2 || !heights.every(valid)) throw Error('Incomplete elevation data.')
    return heights as number[]
  }
  return heights.map((z) => (valid(z) ? z : Number.NaN))
}
