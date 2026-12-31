/**
 * A made-up creek to try the models on: a bending channel, a side stream, eight drillholes, a resistivity line and a
 * spring's flows. All of it is invented here, none is goldflow's fixture or a real place. Free of DOM access.
 */
import type { SurfaceGrid } from '@pgmaps/geo-toolkit/analysis/surface-grid'
import type { Evidence } from './evidence'
import type { Reach } from './network'
import type { DailyFlow } from './study'

const STEPS = 54
const STEP_X = 11
const JOIN_STEP = 22
const SIDE_STEPS = 14
const MOUTH_M = 640
const FALL = 0.011

const across = (x: number) => 34 * Math.sin(x / 62) + 13 * Math.sin(x / 27 + 1)
const bump = (value: number, middle: number, half: number) => Math.exp(-(((value - middle) / half) ** 2))

export function madeUpReaches(): Reach[] {
  const reaches: Reach[] = []
  const add = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    more: Omit<Reach, 'x0' | 'y0' | 'x1' | 'y1' | 'length'>,
  ) => reaches.push({ x0, y0, x1, y1, length: Math.hypot(x1 - x0, y1 - y0), ...more })
  let level = MOUTH_M + 8
  for (let step = 0; step < STEPS; step++) {
    const [x0, x1] = [step * STEP_X, (step + 1) * STEP_X]
    const down = step / STEPS
    // Steeper and narrower near the top, with a flat, wide bar half way.
    const bar = bump(down, 0.55, 0.06)
    const slope = FALL * (1.35 - 0.6 * down) * (1 - 0.6 * bar)
    const width = 6 + 3.5 * down + 4 * bar
    const length = Math.hypot(x1 - x0, across(x1) - across(x0))
    add(x0, across(x0), x1, across(x1), {
      downstream: step === STEPS - 1 ? -1 : step + 1,
      slope,
      width,
      manning: 0.036 + 0.008 * bump(down, 0.25, 0.05),
      share: step < JOIN_STEP ? 0.7 : 1,
      trap: 0.08 + 0.55 * bar,
      z0: level,
      z1: level - slope * length,
    })
    level -= slope * length
  }
  const [joinX, joinY] = [JOIN_STEP * STEP_X, across(JOIN_STEP * STEP_X)]
  const side = (step: number): [number, number] => {
    const back = SIDE_STEPS - step
    return [joinX - back * 7, joinY + back * 9 + 5 * Math.sin(back / 2.2)]
  }
  let sideLevel = reaches[JOIN_STEP].z0! + 3
  for (let step = 0; step < SIDE_STEPS; step++) {
    const [x0, y0] = side(step)
    const [x1, y1] = side(step + 1)
    const slope = 3 / (SIDE_STEPS * 11.6)
    const length = Math.hypot(x1 - x0, y1 - y0)
    add(x0, y0, x1, y1, {
      downstream: step === SIDE_STEPS - 1 ? JOIN_STEP : STEPS + step + 1,
      slope,
      width: 4,
      manning: 0.042,
      share: 0.3,
      trap: 0.1,
      z0: sideLevel,
      z1: sideLevel - slope * length,
    })
    sideLevel -= slope * length
  }
  return reaches
}

const GROUND = { west: -30, east: STEPS * STEP_X, south: -120, north: 210 }

/** How far the made-up ground stands above the creek's bed, `off` metres from the middle of a channel. */
function above(off: number, half: number): number {
  if (off <= half) return 0.2 * (off / half) ** 2
  const beyond = off - half
  // A bank, a flat that rises gently, then the valley's side.
  return 0.2 + Math.min(beyond / 2.5, 1) * 1.1 + 0.02 * beyond + 0.33 * Math.max(0, beyond - 30)
}

/** Made-up ground on a one-metre grid, with the made-up creek and its side stream cut into it. */
export function madeUpGround(): SurfaceGrid {
  const { west, east, south, north } = GROUND
  const [width, height] = [east - west, north - south]
  const reaches = madeUpReaches()
  const values = new Float64Array(width * height)
  for (let row = 0; row < height; row++)
    for (let col = 0; col < width; col++) {
      const [x, y] = [west + 0.5 + col, north - 0.5 - row]
      let level = Infinity
      for (const { x0, y0, x1, y1, length, width: wide, z0, z1 } of reaches) {
        const [dx, dy] = [(x1 - x0) / length, (y1 - y0) / length]
        const share = Math.min(1, Math.max(0, ((x - x0) * dx + (y - y0) * dy) / length))
        const off = Math.hypot(x - x0 - dx * share * length, y - y0 - dy * share * length)
        level = Math.min(level, z0! + (z1! - z0!) * share + above(off, wide / 2))
      }
      values[row * width + col] = level
    }
  return { origin: [west + 0.5, north - 0.5], cellM: 1, width, height, values }
}

export interface MadeUpHole {
  name: string
  x: number
  y: number
  elevation: number
  depth: number
  log: [from: number, to: number, unit: string][]
}

/** Eight holes across the valley. Two stop short of rock, so they say only that it is deeper. */
export function madeUpHoles(): MadeUpHole[] {
  return Array.from({ length: 8 }, (_, index) => {
    const x = 40 + index * 74
    const y = across(x) + (index % 2 ? -26 : 22)
    // An old channel lies under the middle of the valley.
    const rock = 7 + 11 * bump(x, 320, 110)
    const short = index === 3 || index === 6
    const depth = short ? rock * 0.7 : rock + 4
    const beds: [number, string][] = [
      [rock * 0.12, 'silt'],
      [rock * 0.35, 'sand'],
      [rock * 0.55, 'clay'],
      [rock * 0.85, 'gravel'],
      [rock, 'cobble gravel'],
      [Infinity, 'phyllite'],
    ]
    const log: MadeUpHole['log'] = []
    let from = 0
    for (const [to, unit] of beds) {
      if (from >= depth) break
      log.push([from, Math.min(to, depth), unit])
      from = to
    }
    return { name: `Made-up ${index + 1}`, x, y, elevation: MOUTH_M + 10.5 - x * FALL, depth, log }
  })
}

/** Apparent resistivity along the creek, ohm m: lower over the old channel. */
export function madeUpSurvey(): { x: number; y: number; value: number }[] {
  return Array.from({ length: 91 }, (_, index) => {
    const x = (index / 90) * STEPS * STEP_X
    return { x, y: across(x), value: 180 + 18 * Math.sin(x / 40) - 80 * bump(x, 320, 85) }
  })
}

/** Two things noted at the creek. */
export function madeUpEvidence(): Evidence[] {
  const at = (step: number) => ({ x: step * STEP_X, y: across(step * STEP_X) })
  return [
    {
      ...at(18),
      id: 'made-up-stones',
      kind: 'stones',
      title: 'Made-up stream sample',
      date: '2001-07-14',
      place: 'Made up',
      sure: true,
      rows: [['Seen', '50% cobbles, 20% pebbles, 30% sand']],
      source: 'Made up',
    },
    {
      ...at(40),
      id: 'made-up-flow',
      kind: 'flow',
      title: 'Made-up flow reading',
      date: '2001-06-16',
      place: 'Made up, and meant as a rough place',
      sure: false,
      rows: [['Flow', '2.4 m³/s']],
      source: 'Made up',
    },
  ]
}

/** Daily water temperatures by month and day: a cold spring warming, °C. */
export function madeUpTemperatures(): Map<string, number> {
  return new Map(
    madeUpDays().map(({ date }, day) => [
      date.slice(5),
      Number((1.5 + 0.19 * day + 0.6 * Math.sin(day / 2.3)).toFixed(2)),
    ]),
  )
}

/** Thirty-five spring days with three rises, `size` times as high as the first year's. */
export function madeUpDays(year = 2001, size = 1): DailyFlow[] {
  const start = Date.UTC(year, 3, 27)
  return Array.from({ length: 35 }, (_, day) => ({
    date: new Date(start + day * 86400000).toISOString().slice(0, 10),
    discharge: Number((size * (2 + 5 * bump(day, 3, 1.6) + 17 * bump(day, 18, 4) + 7 * bump(day, 28, 2.2))).toFixed(2)),
    estimated: false,
  }))
}
