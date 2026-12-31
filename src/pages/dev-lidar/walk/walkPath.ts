/**
 * Where a walk goes and what it shows when (`docs/lidar-walk.md`): a straight line at eye height that keeps clear of
 * every measured crown and has something to look at, the camera along it, and the wipe between the returns and the model.
 * DOM-free and network-free.
 */
import type { Crown } from '@/lib/forestry/forestScene'
import type { LiveCamera } from '@/lib/engines/liveScene'

export const EYE_HEIGHT = 1.7
/** Metres walked, and how long the walk and its wipes take, seconds. */
export const WALK_LENGTH = 7
export const WALK_SECONDS = 8

/** A low plant, metres in the tile's frame (`measuredShrubs`). */
export type Shrub = { east: number; north: number; height: number; width: number }

export type Walk = {
  from: [east: number, north: number]
  bearingDegrees: number
  /** Up from level, so that the ground ahead sits low in the picture. */
  pitchDegrees: number
}

type Ground = (east: number, north: number) => number
const radians = (degrees: number) => (degrees * Math.PI) / 180

function along({ from, bearingDegrees }: Pick<Walk, 'from' | 'bearingDegrees'>, metres: number): [number, number] {
  const b = radians(bearingDegrees)
  return [from[0] + Math.sin(b) * metres, from[1] + Math.cos(b) * metres]
}

/**
 * The walk over a hectare with the best view: every start on a 5 m grid within `reach` and every 15°, scored by the
 * trees standing ahead at a distance where they can be taken in, and refused where the way passes under a crown, leaves
 * the hectare, climbs too steeply or brushes a shrub. A shrub close ahead, which would fill the picture, counts against. In a hectare without trees the view across the slope wins. The same answer every
 * time.
 */
export function chooseWalk(crowns: readonly Crown[], shrubs: readonly Shrub[], ground: Ground, reach = 40): Walk {
  let best: Walk | null = null
  let most = -Infinity
  for (let north = -reach; north <= reach; north += 5)
    for (let east = -reach; east <= reach; east += 5)
      for (let bearingDegrees = 0; bearingDegrees < 360; bearingDegrees += 15) {
        const line = { from: [east, north] as [number, number], bearingDegrees }
        const [endEast, endNorth] = along(line, WALK_LENGTH)
        if (Math.max(Math.abs(endEast), Math.abs(endNorth)) > reach + 5) continue
        const foot = ground(east, north)
        const climb = (ground(endEast, endNorth) - foot) / WALK_LENGTH
        const [aheadEast, aheadNorth] = along(line, 30)
        const rise = (ground(aheadEast, aheadNorth) - foot) / 30
        if (![climb, rise].every(Number.isFinite) || Math.abs(climb) > 0.45) continue
        const b = radians(bearingDegrees)
        let score = -Math.abs(rise - 0.12) * 6
        let clear = true
        let near = 0
        for (const [x, y, , height, width] of crowns) {
          const dx = x - east
          const dy = y - north
          const ahead = dx * Math.sin(b) + dy * Math.cos(b)
          const aside = Math.abs(dx * Math.cos(b) - dy * Math.sin(b))
          const past = ahead - Math.max(0, Math.min(WALK_LENGTH, ahead))
          if (Math.hypot(past, aside) < width / 2 + 2) {
            clear = false
            break
          }
          if (ahead < 12 || ahead > 60 || aside > ahead * 0.4) continue
          // A whole tree in view counts most; a screen of them, or one too near to see, adds little.
          score += Math.exp(-(((ahead - 1.3 * height) / 18) ** 2)) * (1 - aside / (ahead * 0.5))
        }
        for (const { east: x, north: y, width } of clear ? shrubs : []) {
          const ahead = (x - east) * Math.sin(b) + (y - north) * Math.cos(b)
          const aside = Math.abs((x - east) * Math.cos(b) - (y - north) * Math.sin(b))
          const past = ahead - Math.max(0, Math.min(WALK_LENGTH, ahead))
          if (Math.hypot(past, aside) < width / 2 + 1.2) {
            clear = false
            break
          }
          if (ahead > 0 && ahead < WALK_LENGTH + 6 && aside < 4) near += 1
        }
        if (!clear) continue
        // More than a few trees close off the view.
        score = Math.min(score, 4 - 0.25 * Math.max(0, score - 4)) - near
        if (score > most) {
          most = score
          best = { ...line, pitchDegrees: Math.max(-4, Math.min(12, (Math.atan(rise) * 180) / Math.PI + 4)) }
        }
      }
  if (!best) throw Error('No clear way through this hectare')
  return best
}

/** The camera `seconds` into a walk, over and over: the eye follows the ground, smoothed over a stride. */
export function walkCamera(walk: Walk, ground: Ground, zero: number, seconds: number, fov = 58): LiveCamera {
  const t = Math.max(0, Math.min(1, seconds / WALK_SECONDS))
  const metres = t * WALK_LENGTH
  let height = 0
  for (let i = -2; i <= 2; i += 1) height += ground(...along(walk, metres + i * 0.6)) / 5
  const [east, north] = along(walk, metres)
  return {
    position: [east, north, zero + height + EYE_HEIGHT],
    // A slow look to one side, as in a walk; the way is straight.
    bearingDegrees: (walk.bearingDegrees + 6 * (t - 0.5) + 360) % 360,
    pitchDegrees: walk.pitchDegrees,
    verticalFovDegrees: fov,
  }
}

const ease = (x: number) => {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

/** How much of the width shows the returns, 0 to 1, `seconds` into a walk: out to all of it, held, and back to none. */
export function wipeAt(seconds: number): number {
  return ease((seconds + 0.4) / 2.2) * (1 - ease((seconds - 2.9) / 2.3))
}
