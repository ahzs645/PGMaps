/**
 * The chairs, cabins and bars going round on a hill's lifts, for both its maps (`docs/ski-hills.md`, Moving lifts). How
 * many there are, how fast they go and where each is at a moment is the ride's own `LiftLine`, from the same facts, so
 * the map and the ride run a lift alike. They are for show: nothing here knows whether a lift is open. DOM-free.
 */
import { LiftLine } from '@hart-ski-hill'
import type { GroundPoint } from '@/lib/geo/terrainFraming'
import type { SkiLift } from './skiHill'
import { shares } from './trailMap'

/** A belt has nothing hanging from it, so it has no picture. */
type CarrierKind = Exclude<SkiLift['kind'], 'carpet'>
const AERIALWAY: Record<CarrierKind, string> = { gondola: 'gondola', chair: 'chair_lift', surface: 'drag_lift' }
export const CARRIER_IMAGES: Record<CarrierKind, string> = {
  gondola: 'ski-carrier-cabin',
  chair: 'ski-carrier-chair',
  surface: 'ski-carrier-bar',
}

export interface RunningLift {
  id: string
  image: string
  run: LiftLine
  line: readonly GroundPoint[]
  /** How far up the lift each point of `line` is, as a share. */
  at: readonly number[]
  /** Half the length of its name, which the maps write in the middle of the lift, in pixels. */
  name: number
}

/** Half a letter of a lift's name at its largest (`NAME_SIZE`). */
const LETTER_PX = 4

/** `even`: the lines are a picture's, whose points are at even steps along the ground (`hillOnPicture`). */
export function runningLifts(lifts: readonly SkiLift[], even: boolean): RunningLift[] {
  return lifts.flatMap(({ id, name, kind, line, lengthM, topM, bottomM, seats, perHour, rideMinutes }) => {
    if (kind === 'carpet' || line.length < 2 || !(lengthM > 0)) return []
    const run = new LiftLine(
      {
        id,
        name: name ?? id,
        aerialway: AERIALWAY[kind],
        // Straight, along x: `x` is then metres up the lift, and `z` which rope.
        line: [
          { x: 0, z: 0 },
          { x: lengthM, z: 0 },
        ],
        seats: seats ?? undefined,
        perHour: perHour ?? undefined,
        rideMinutes: rideMinutes ?? undefined,
      },
      { groundAt: (x) => bottomM + ((topM - bottomM) * x) / lengthM },
    )
    const at = even ? line.map((_, i) => i / (line.length - 1)) : shares(line)
    return [{ id, image: CARRIER_IMAGES[kind], run, line, at, name: name ? name.length * LETTER_PX + 10 : 0 }]
  })
}

/** The place a share of the way along a line. */
export function placeAt({ line, at }: Pick<RunningLift, 'line' | 'at'>, share: number): [number, number] {
  let i = 1
  while (i < line.length - 1 && at[i] < share) i++
  const t = Math.min(1, Math.max(0, (share - at[i - 1]) / (at[i] - at[i - 1] || 1)))
  const [a, b] = [line[i - 1], line[i]]
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** The least room between two on one rope, and how far each rope is drawn from the lift's line, in pixels. */
const LEAST_GAP_PX = 20
const ROPE_PX = 5
/** A lift shorter than this on the screen is only its line. */
const LEAST_LIFT_PX = 40
/** From far off a true speed cannot be seen, so the clock runs faster there, up to `FASTEST` times. */
const SEEN_PX_PER_S = 7
const FASTEST = 8

export type Project = (place: [number, number]) => { x: number; y: number }
const ends = ({ line }: RunningLift, project: Project) => {
  const [foot, top] = [line[0], line[line.length - 1]].map(([x, y]) => project([x, y]))
  const [dx, dy] = [top.x - foot.x, top.y - foot.y]
  return { dx, dy, px: Math.hypot(dx, dy) }
}

/** How many times faster than the hill's own clock to run, a power of two so that a small zoom rarely changes it. */
export function clockSpeed(lifts: readonly RunningLift[], project: Project): number {
  let px = 0
  let seconds = 0
  for (const lift of lifts) {
    px += ends(lift, project).px
    seconds += lift.run.lengthM / lift.run.speed
  }
  return seenSpeed(px, seconds)
}

/** The same, for what covers `px` pixels in `seconds` of the hill's clock. */
export function seenSpeed(px: number, seconds: number): number {
  const seen = seconds ? px / seconds : 0
  return seen > 0 ? Math.min(FASTEST, Math.max(1, 2 ** Math.ceil(Math.log2(SEEN_PX_PER_S / seen)))) : 1
}

/**
 * Where every chair, cabin and bar is when the hill's clock reads `clock` seconds. The two ropes are a few pixels apart
 * at any zoom, going up on the right as on the hill, and where they would crowd only every second, fourth or eighth is drawn.
 * None is drawn over the lift's name.
 */
export function carrierFeatures(
  lifts: readonly RunningLift[],
  clock: number,
  project: Project,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: lifts.flatMap((lift) => {
      const { run, image } = lift
      const { dx, dy, px } = ends(lift, project)
      if (!(px >= LEAST_LIFT_PX)) return []
      const gap = (px * 2) / run.carriers
      const every = 2 ** Math.max(0, Math.ceil(Math.log2(LEAST_GAP_PX / gap)))
      const features: GeoJSON.Feature<GeoJSON.Point>[] = []
      for (let i = 0; i < run.carriers; i += every) {
        const carrier = run.carrier(i, clock)
        const share = carrier.x / run.lengthM
        if (lift.name && Math.abs(share - 0.5) * px < lift.name) continue
        const side = (ROPE_PX * carrier.z) / run.half
        features.push({
          type: 'Feature',
          properties: { image, offset: [(-dy / px) * side, (dx / px) * side] },
          geometry: { type: 'Point', coordinates: placeAt(lift, share) },
        })
      }
      return features
    }),
  }
}
