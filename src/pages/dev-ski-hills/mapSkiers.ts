/**
 * Skiers coming down a hill's runs, for both its maps (`docs/ski-hills.md`, Other skiers). They are made up, for the life
 * of it: nobody was counted, and one on a run does not say that it is open. DOM-free.
 */
import { groundMetres, type GroundPoint } from '@/lib/geo/terrainFraming'
import { placeAt, seenSpeed, type Project } from './liftCarriers'
import { runPieces, type RunReport } from './runReport'
import type { Rating, SkiHill } from './skiHill'
import { shares } from './trailMap'

/** Their pictures, by the colour of a jacket. */
export const SKIER_IMAGES = { 'ski-skier-red': '#c8372d', 'ski-skier-blue': '#1f5fa8', 'ski-skier-gold': '#d08a12' }
const LOOKS = Object.keys(SKIER_IMAGES)

/** Metres a second, by the run; across country it is a skier's own legs. */
const SPEED: Record<Rating, number> = { easy: 5.5, intermediate: 8, advanced: 10, expert: 9 }
const NORDIC_MPS = 4
/** Metres of run to each skier at the most, and how many pixels of a run there are to each on the screen. */
const APART_M = 60
const APART_PX = 120
/** How far they turn to either side of the run's line, in pixels, and how many metres a turn takes. */
const SWING_PX = 3
const TURN_M = 38

export interface SkiedRun {
  line: readonly GroundPoint[]
  /** How far down each point of `line` is, as a share. */
  at: readonly number[]
  lengthM: number
  speed: number
}

const metresOf = (line: readonly GroundPoint[]) =>
  line.reduce((sum, point, i) => (i ? sum + groundMetres(line[i - 1], point) : 0), 0)

/** Nobody is on what the resort's `report` says is closed. `even`: the lines are a picture's, whose points are at even steps along the ground (`hillOnPicture`). */
export function skiedRuns(hill: Pick<SkiHill, 'runs' | 'nordic'>, report: RunReport | null, even: boolean): SkiedRun[] {
  return hill.runs.flatMap((run) => {
    const points = run.parts.reduce((sum, { line }) => sum + line.length, 0)
    return runPieces(run, report).flatMap(({ line, rating, state }) => {
      if (line.length < 2 || state === 'closed') return []
      // Down the hill, whichever way it was mapped; a trail across country keeps its own direction.
      const down = hill.nordic || line[0][2] >= line[line.length - 1][2] ? line : [...line].reverse()
      const lengthM = even ? (run.lengthM * line.length) / points : metresOf(line)
      if (!(lengthM > 60)) return []
      return [
        {
          line: down,
          at: even ? down.map((_, i) => i / (down.length - 1)) : shares(down),
          lengthM,
          speed: hill.nordic ? NORDIC_MPS : SPEED[rating ?? 'intermediate'],
        },
      ]
    })
  })
}

function pixels({ line }: SkiedRun, project: Project): number {
  // Its ends and two places between are enough of its bends for a measure.
  const seen = [0, 1, 2, 3].map((i) => {
    const [x, y] = line[Math.round(((line.length - 1) * i) / 3)]
    return project([x, y])
  })
  return seen.reduce((sum, p, i) => (i ? sum + Math.hypot(p.x - seen[i - 1].x, p.y - seen[i - 1].y) : 0), 0)
}

export function skiersSpeed(runs: readonly SkiedRun[], project: Project): number {
  let px = 0
  let seconds = 0
  for (const run of runs) {
    px += pixels(run, project)
    seconds += run.lengthM / run.speed
  }
  return seenSpeed(px, seconds)
}

/** The same number, 0 to 1, for the same skier. */
const roll = (run: number, skier: number) => {
  const v = Math.sin(run * 12.9898 + skier * 78.233 + 1.7) * 43758.5453
  return v - Math.floor(v)
}

/**
 * Where every skier is when the hill's clock reads `clock` seconds. From farther off fewer of them are drawn, always the
 * same ones first, so a hill of many short trails has no more than one of a few long runs.
 */
export function skierFeatures(
  runs: readonly SkiedRun[],
  clock: number,
  project: Project,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: runs.flatMap((run, r) => {
      const px = pixels(run, project)
      const many = Math.max(1, Math.round(run.lengthM / APART_M))
      const shown = px / (APART_PX * many)
      const features: GeoJSON.Feature<GeoJSON.Point>[] = []
      for (let i = 0; i < many; i++) {
        if (roll(r, i) >= shown) continue
        const start = (i + 0.7 * roll(i + 5, r)) / many
        const share = ((clock * run.speed) / run.lengthM + start) % 1
        const turn = Math.sin((share * run.lengthM * 2 * Math.PI) / TURN_M + r + i) * SWING_PX
        features.push({
          type: 'Feature',
          properties: { image: LOOKS[(r + i) % LOOKS.length], offset: [turn, 0] },
          geometry: { type: 'Point', coordinates: placeAt(run, share) },
        })
      }
      return features
    }),
  }
}
