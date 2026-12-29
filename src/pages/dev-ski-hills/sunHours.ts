import { clockMoment } from '@/lib/engines/environment'
import { sunPosition } from '@/lib/geo/solarPosition'

/**
 * When a run or lift is in the sun today: the sun's place against the ground's own horizon, worked out ahead by
 * `scripts/ski-hills/build_horizon.py`. The ground's shadow only, not the trees' or cloud's. DOM-free.
 */

/** `data/<hill>-horizon.json`. */
export interface HillHorizon {
  /** How many directions a place has, clockwise from true north. */
  directions: number
  stepsPerDegree: number
  /** By run or lift: places evenly along it, each two hexadecimal digits a direction. */
  lines: Readonly<Record<string, readonly string[]>>
}

/** Minutes after midnight on the hill's clock: the bar's ends, one cell of it, and how finely the sun is followed. */
export const SUN_FROM = 8 * 60
export const SUN_TO = 17 * 60
export const SUN_CELL = 30
const STEP = 5

export interface SunHours {
  /** The share of the line in the sun, 0 to 1, over each `SUN_CELL` from `SUN_FROM`. */
  cells: number[]
  /** When at least half of the line is in the sun, in minutes after midnight. */
  spells: Array<[from: number, to: number]>
  /** The most of the line in the sun at any time. */
  most: number
}

const TURN = 360

/** The ground's angle in degrees over a place, between the two directions each side of a bearing. */
export function horizonAt(place: string, bearing: number, { directions, stepsPerDegree }: HillHorizon): number {
  const at = ((((bearing % TURN) + TURN) % TURN) / TURN) * directions
  const left = Math.floor(at) % directions
  const angle = (i: number) => parseInt(place.slice(i * 2, i * 2 + 2), 16) / stepsPerDegree
  const share = at - Math.floor(at)
  return angle(left) * (1 - share) + angle((left + 1) % directions) * share
}

/** Null for a line the file does not have. `day` is any instant of the day, read on the hill's own clock. */
export function sunHours(
  horizon: HillHorizon,
  id: string,
  hill: { lng: number; lat: number },
  day: Date,
): SunHours | null {
  const places = horizon.lines[id]
  if (!places?.length) return null
  const start = clockMoment({ time: '08:00' }, hill, day).instant
  const lit: number[] = []
  // The middle of each step, so a cell weighs its own minutes and none of the next one's.
  for (let minute = SUN_FROM; minute < SUN_TO; minute += STEP) {
    const sun = sunPosition(start + (minute - SUN_FROM + STEP / 2) * 60_000, hill)
    const up = (place: string) =>
      sun.elevationDegrees > 0 && sun.elevationDegrees > horizonAt(place, sun.azimuthDegrees, horizon)
    lit.push(places.filter(up).length / places.length)
  }
  const each = SUN_CELL / STEP
  const cells = Array.from({ length: lit.length / each }, (_, i) => {
    const cell = lit.slice(i * each, (i + 1) * each)
    return cell.reduce((a, b) => a + b, 0) / each
  })
  const spells: SunHours['spells'] = []
  lit.forEach((share, i) => {
    if (share < 0.5) return
    const from = SUN_FROM + i * STEP
    const last = spells.at(-1)
    if (last?.[1] === from) last[1] = from + STEP
    else spells.push([from, from + STEP])
  })
  return { cells, spells, most: Math.max(...lit) }
}

/** The time on the hill's own clock, in minutes after midnight. */
export const hillClock = (now: Date, hill: { lng: number; lat: number }) =>
  Math.floor((now.getTime() - clockMoment({ time: '08:00' }, hill, now).instant) / 60_000) + 8 * 60

/** `9:05`, as the times on a lift ticket are said. */
export const clockTime = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`

/** The bar in words. A spell that starts or ends with the bar is not said to start or end there. */
export function sunInShort({ spells, most }: SunHours): string {
  if (!most) return 'In the shade all day'
  if (!spells.length) return 'Mostly in the shade'
  const [from, to] = [spells[0][0], spells[spells.length - 1][1]]
  if (spells.length > 2) return `On and off from ${clockTime(from)} to ${clockTime(to)}`
  if (spells.length === 1) {
    if (from === SUN_FROM && to === SUN_TO) return 'In the sun all day'
    if (from === SUN_FROM) return `In the sun until ${clockTime(to)}`
    if (to === SUN_TO) return `In the sun from ${clockTime(from)}`
  }
  return `In the sun ${spells.map(([a, b]) => `${clockTime(a)} to ${clockTime(b)}`).join(' and ')}`
}
