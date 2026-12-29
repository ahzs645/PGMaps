/**
 * A creek as straight reaches joined downstream: what the grain models on `/dev/goldflow` run through.
 *
 * Provenance: the reach table's columns are those goldflow documents (docs/SPATIAL.md, github.com/amirrad98/goldflow
 * at 1f0953f), so its study files open here. goldflow has no licence, so none of its code is used: everything in
 * `src/lib/goldflow` is written from its method documents and the papers they cite (docs/goldflow.md).
 * Free of DOM access.
 */
export interface Reach {
  x0: number
  y0: number
  x1: number
  y1: number
  /** Metres. */
  length: number
  /** The next reach's index, or -1 at an outlet. */
  downstream: number
  slope: number
  width: number
  manning: number
  /** Share of the outlet's discharge carried here. */
  share: number
  /** 0 to 1: how readily a grain that stops here stays trapped. */
  trap: number
  /** Bed elevation at each end, metres, where known. */
  z0: number | null
  z1: number | null
}

export interface Network {
  reaches: readonly Reach[]
  /** Reaches nothing flows into. */
  heads: readonly number[]
  /** Metres along the main stem to each reach's start: the path from the first head to its outlet. */
  station: readonly number[]
  /** Reaches of the main stem, in order downstream. */
  stem: readonly number[]
  /** Length of the main stem, metres. */
  length: number
}

/** A reason a person can act on, shown as it is. */
export class CreekError extends Error {}

const JOIN_M = 0.01
const SHARE_SLACK = 1e-6

/** Checks a creek and works out its order. Throws a `CreekError` naming the first reach that cannot be used. */
export function buildNetwork(reaches: readonly Reach[]): Network {
  if (!reaches.length) throw new CreekError('The creek has no reaches.')
  const inflow = new Float64Array(reaches.length)
  const joined = new Uint8Array(reaches.length)
  let outlets = 0
  reaches.forEach((reach, index) => {
    const wrong = (what: string) => new CreekError(`Reach ${index}: ${what}.`)
    const { x0, y0, x1, y1, length, slope, width, manning, share, trap, downstream } = reach
    if (![x0, y0, x1, y1].every(Number.isFinite)) throw wrong('coordinates are missing')
    for (const [value, name] of [
      [length, 'length'],
      [slope, 'slope'],
      [width, 'width'],
      [manning, 'Manning n'],
      [share, 'discharge share'],
    ] as const)
      if (!(value > 0) || !Number.isFinite(value)) throw wrong(`${name} must be above zero`)
    if (!(trap >= 0 && trap <= 1)) throw wrong('trap must be from 0 to 1')
    if (downstream === -1) {
      outlets += share
      return
    }
    const next = reaches[downstream]
    if (!next || downstream === index) throw wrong('its downstream reach does not exist')
    if (Math.hypot(next.x0 - x1, next.y0 - y1) > JOIN_M) throw wrong(`it does not meet reach ${downstream}`)
    inflow[downstream] += share
    joined[downstream] = 1
  })
  reaches.forEach(({ share }, index) => {
    if (joined[index] && Math.abs(inflow[index] - share) > SHARE_SLACK)
      throw new CreekError(`Reach ${index}: what flows in is not what flows on.`)
  })
  if (Math.abs(outlets - 1) > SHARE_SLACK) throw new CreekError('The outlets do not carry the whole discharge.')
  const heads = reaches.flatMap((_, index) => (joined[index] ? [] : [index]))
  if (!heads.length) throw new CreekError('The creek runs in a circle.')

  const stem: number[] = []
  for (let at = heads[0]; at !== -1; at = reaches[at].downstream) {
    if (stem.length > reaches.length) throw new CreekError('The creek runs in a circle.')
    stem.push(at)
  }
  const station = new Array<number>(reaches.length).fill(NaN)
  let along = 0
  for (const index of stem) {
    station[index] = along
    along += reaches[index].length
  }
  // A tributary is placed by its distance to the stem, counted back from where it joins.
  const place = (index: number, seen: number): number => {
    if (seen > reaches.length) throw new CreekError('The creek runs in a circle.')
    if (Number.isNaN(station[index])) {
      const { downstream, length } = reaches[index]
      station[index] = downstream === -1 ? 0 : place(downstream, seen + 1) - length
    }
    return station[index]
  }
  reaches.forEach((_, index) => place(index, 0))
  return { reaches, heads, station, stem, length: along }
}

/** The point `offset` metres down a reach. */
export function pointOn({ x0, y0, x1, y1, length }: Reach, offset: number): [number, number] {
  const share = Math.min(1, Math.max(0, offset / length))
  return [x0 + (x1 - x0) * share, y0 + (y1 - y0) * share]
}

/** The point some metres down the main stem. */
export function placeAlong({ reaches, stem, station }: Network, along: number): [number, number] {
  const index = stem.filter((reach) => station[reach] <= along).at(-1) ?? stem[0]
  return pointOn(reaches[index], along - station[index])
}

/** The nearest place on the main stem to a point: metres along it, and how far off it the point is. */
export function nearestOnStem({ reaches, stem, station }: Network, x: number, y: number) {
  let best = { along: 0, off: Infinity }
  for (const index of stem) {
    const reach = reaches[index]
    const [dx, dy] = [reach.x1 - reach.x0, reach.y1 - reach.y0]
    const share = Math.min(1, Math.max(0, ((x - reach.x0) * dx + (y - reach.y0) * dy) / (dx * dx + dy * dy)))
    const off = Math.hypot(x - reach.x0 - dx * share, y - reach.y0 - dy * share)
    if (off < best.off) best = { along: station[index] + share * reach.length, off }
  }
  return best
}
