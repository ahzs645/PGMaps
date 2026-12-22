/** The ground a slope condition is about, from the heights read across its pipe. */
import { pointOnBearing, stationAlong } from '@pgmaps/geo-toolkit/calculations/corridor-geometry'
import type { Point, TwinCondition, TwinSite } from './model'

/** Heights are read every 40 m, the middle one at the pipe, left to right looking along it. */
const STEP = 40
/** Fall between two readings, metres, from which the ground counts as part of the slope: about 10 degrees. */
const STEEP = 7
/** Metres of pipe either side of the place that the outline covers. The next readings are 250 m on. */
const HALF = 110

export interface SlopeGround {
  km: number
  /** Degrees over 60 m at the pipe. */
  steepness: number
  /** Metres right of the pipe, and the height there. */
  section: { offset: number; height: number }[]
  /** Offsets of the top and the foot of the steep ground. */
  crest: number
  toe: number
  fall: number
  ring: Point[]
  /** Down the slope, top to foot. */
  arrows: Point[][]
  /** Where a label at its top goes. */
  top: Point
}

export function slopeGround(site: TwinSite, condition: Pick<TwinCondition, 'kind' | 'asset'>): SlopeGround | null {
  const line = site.lines.find(({ id }) => id === condition.asset)
  const rows = line && site.slopes?.[line.id]
  if (condition.kind !== 'slope' || !line || !rows?.length) return null
  const [km, steepness, heights] = rows.reduce((a, b) => (b[1] > a[1] ? b : a))
  const middle = (heights.length - 1) / 2
  // Follow the ground up and down from the pipe for as long as it keeps falling.
  const down = heights[middle + 1] < heights[middle - 1] ? 1 : -1
  let [top, foot] = [middle, middle]
  while (heights[top - down] - heights[top] >= STEEP) top -= down
  while (heights[foot] - heights[foot + down] >= STEEP) foot += down
  if (top === foot) return null
  const [crest, toe] = [(top - middle) * STEP, (foot - middle) * STEP]
  const { point, bearing } = stationAlong(line.path, km * 1000)
  const at = (along: number, right: number) =>
    pointOnBearing(pointOnBearing(point, bearing, along), bearing + 90, right) as Point
  const [centre, half] = [(crest + toe) / 2, Math.abs(toe - crest) / 2]
  // A box with round corners: the ground was read along one section, so its ends are not known any better.
  const bulge = (value: number) => Math.sign(value) * Math.abs(value) ** 0.55
  const ring = Array.from({ length: 49 }, (_, i) => {
    const angle = ((i % 48) / 48) * 2 * Math.PI
    return at(HALF * bulge(Math.cos(angle)), centre + half * bulge(Math.sin(angle)))
  })
  return {
    km,
    steepness,
    section: heights.map((height, i) => ({ offset: (i - middle) * STEP, height })),
    crest,
    toe,
    fall: heights[top] - heights[foot],
    ring,
    arrows: [-60, 0, 60].map((along) => [
      at(along, centre + (crest - centre) * 0.8),
      at(along, centre + (toe - centre) * 0.8),
    ]),
    top: at(0, crest),
  }
}
