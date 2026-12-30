/**
 * One release of grains carried through a run of daily flows, over gravel that opens and closes on them.
 * Free of DOM access.
 *
 * A grain at rest is covered by gravel until a flood stirs down to it, and only an exposed grain in strong enough
 * water moves again. Its resting place keeps one stirring rank until it moves, so a grain that sat through a flood
 * does not get a new chance of moving every hour. Written from goldflow's docs/BED_STORAGE.md (see `network.ts`).
 */
import { seededRandom } from '@/lib/seededRandom'
import { averageAlong, gapChance, layerDepth, shieldsOf, STIR_CAP, stirredDepth, type RockSlots } from './bed'
import { criticalShear, motionsIn, restartRate, type GrainKind, type Motion } from './grain'
import type { Network } from './network'
import { shareSizes } from './transport'
import type { Flow } from './water'

export const DAY_S = 86400

/** What a grain is doing at the end of a day. */
export const RESTS = ['unreleased', 'moving', 'surface', 'buried', 'slot', 'exited'] as const
const MOVING = 1
const SURFACE = 2
const BURIED = 3
const SLOT = 4
const GONE = 5
export const atRest = (rest: number) => rest === SURFACE || rest === BURIED || rest === SLOT

/** A share of the bed's surface and the stone sizes in it, metres. Null sizes for sand or silt that lets nothing in. */
export interface StoneClass {
  share: number
  sizes: readonly [number, number] | null
}

export interface Bed {
  /** Median stone in each reach, metres. */
  stone: ArrayLike<number>
  /** The mix a landing meets in each reach. Without it every stone is the median. */
  mix?: readonly (readonly StoneClass[])[]
  /** Share of the gaps between stones that are open. */
  open: number
  /** Layers a grain can fall through. */
  layers: number
  /** Metres of creek over which the shear that stirs the gravel is averaged. */
  span: number
  /** False keeps the gravel still: nothing is covered or uncovered. */
  exchange: boolean
  slots: RockSlots | null
}

export interface StorageOptions {
  network: Network
  /** One a day. The same object for days with the same water saves time. */
  days: readonly Flow[]
  sizes: readonly number[]
  kind: GrainKind
  /** The water's viscosity on each day, m²/s, in place of the one in `kind`. */
  viscosities?: readonly number[] | null
  count: number
  /** Days over which grains are let go. */
  releaseDays: number
  /** Reaches they start from, or null for every headwater. */
  sources: readonly number[] | null
  bed: Bed
  /** Days (from 0) that start with new stirring ranks for the grains at rest. */
  renew: readonly number[]
  seed: number
}

/** Every array is by day then grain, at the end of the day. */
export interface StorageRun {
  days: number
  count: number
  size: Uint8Array
  rest: Uint8Array
  /** 1 once a grain has travelled. */
  travelled: Uint8Array
  /** Times it has moved again after a rest. */
  restarts: Uint16Array
  /** Metres along the creek. */
  along: Float32Array
  /** Metres of gravel on top of it. */
  cover: Float32Array
}

/**
 * When the ranks are drawn again: the first day the water rises at or after each new stretch of days begins, counting
 * a rise over the last day of the stretch before.
 */
export function renewalDays(discharges: readonly number[], starts: readonly number[]): number[] {
  return starts.flatMap((start, stretch) => {
    if (start === 0) return []
    for (let day = start; day < (starts[stretch + 1] ?? discharges.length); day++)
      if (discharges[day] > discharges[day - 1]) return [day]
    return []
  })
}

interface Water {
  motions: Motion[][]
  depth: Float64Array
  shear: Float64Array
  stirred: Float64Array
  /** Pull that moves each size, Pa. */
  thresholds: number[]
}

export function runStorage(options: StorageOptions): StorageRun {
  const { network, days, sizes, count, bed, seed } = options
  const { reaches, station, heads } = network
  const random = seededRandom(seed)
  const sources = options.sources ?? heads
  const window = options.releaseDays * DAY_S
  const renew = new Set(options.renew)

  // Kept by flow, then by viscosity: a season repeated has the same few of both.
  const waters = new Map<Flow, Map<number | undefined, Water>>()
  const waterOf = (day: number): Water => {
    const flow = days[day]
    const viscosity = options.viscosities?.[day] ?? options.kind.viscosity
    let known = waters.get(flow)
    if (!known) waters.set(flow, (known = new Map()))
    let water = known.get(viscosity)
    if (!water) {
      const kind = { ...options.kind, viscosity }
      const averaged = averageAlong(network, flow.shear, bed.span)
      water = {
        motions: motionsIn(sizes, kind, flow),
        depth: flow.depth,
        shear: flow.shear,
        stirred: averaged.map((shear, reach) => (bed.exchange ? stirredDepth(shear, bed.stone[reach]) : 0)),
        thresholds: sizes.map((size) => criticalShear(size, kind)),
      }
      known.set(viscosity, water)
    }
    return water
  }

  const cells = days.length * count
  const run: StorageRun = {
    days: days.length,
    count,
    size: shareSizes(count, sizes.length, random),
    rest: new Uint8Array(cells),
    travelled: new Uint8Array(cells),
    restarts: new Uint16Array(cells),
    along: new Float32Array(cells),
    cover: new Float32Array(cells),
  }
  const wait = (rate: number) => (rate > 0 ? -Math.log(1 - random()) / rate : Infinity)

  for (let grain = 0; grain < count; grain++) {
    const size = run.size[grain]
    const diameter = sizes[size]
    const released = random() * window
    let reach = sources[Math.floor(random() * sources.length)]
    let offset = 0
    let rest = 0
    let travelled = false
    let restarts = 0
    /** Its place's stirring rank, how deep it lies below the bed's usual surface, and the gravel over it. */
    let rank = 0
    let depth = 0
    let cover = 0

    const land = (water: Water) => {
      rank = wait(1)
      const stirred = rank * water.stirred[reach]
      depth = stirred
      cover = 0
      rest = SURFACE
      if (!travelled || !(water.depth[reach] > 0)) return
      const { slots } = bed
      let overCrack = false
      if (slots && diameter < slots.aperture && diameter < slots.depth) {
        const chance = random()
        if (stirred >= slots.mantle) {
          if (chance < slots.open * (1 - diameter / slots.aperture)) {
            depth = slots.mantle
            rest = SLOT
            return
          }
        } else overCrack = chance < slots.open
      }
      const stone = stoneAt(bed, reach, random)
      if (stone === null || random() >= bed.open * gapChance(diameter, stone)) return
      const fallen = bed.layers * layerDepth(stone)
      if (slots && overCrack && stirred + fallen > slots.mantle) return
      depth = stirred + fallen
      cover = fallen
      rest = BURIED
    }

    for (let day = 0; day < days.length; day++) {
      const water = waterOf(day)
      const end = (day + 1) * DAY_S
      let time = day * DAY_S
      const inReach = water.motions[size]
      if (rest === 0 && released < end) {
        rest = MOVING
        time = released
      }
      if (atRest(rest)) {
        if (renew.has(day)) rank = wait(1)
        // A dry bed keeps the cover it had.
        if (water.depth[reach] > 0) {
          cover = Math.max(0, depth - rank * water.stirred[reach])
          if (rest !== SLOT) rest = cover > 0 ? BURIED : SURFACE
        }
      }
      while (rest !== 0 && rest !== GONE && time < end) {
        const motion = inReach[reach]
        if (rest !== MOVING) {
          let rate = 0
          if (cover <= 0)
            rate =
              rest === SLOT
                ? water.depth[reach] > 0
                  ? 0.06 *
                    Math.min(10, Math.max(0, (bed.slots!.shear * water.shear[reach]) / water.thresholds[size] - 1))
                  : 0
                : restartRate(motion)
          time += wait(rate)
          if (time >= end) break
          rest = MOVING
          restarts++
          continue
        }
        if (!motion.mobile) {
          land(water)
          continue
        }
        const { length, downstream } = reaches[reach]
        const toEnd = (length - offset) / motion.speed
        const toStop = wait(motion.stop)
        const step = Math.min(toEnd, toStop, end - time)
        time += step
        offset += motion.speed * step
        if (step > 0) travelled = true
        if (step === toEnd) {
          if (downstream === -1) {
            rest = GONE
            offset = length
          } else {
            reach = downstream
            offset = 0
          }
        } else if (step === toStop) land(water)
      }
      const at = day * count + grain
      run.rest[at] = rest
      run.travelled[at] = travelled ? 1 : 0
      run.restarts[at] = restarts
      run.along[at] = station[reach] + offset
      run.cover[at] = atRest(rest) ? cover : 0
    }
  }
  return run
}

/** The stone a landing meets, or null for a patch that lets nothing in. */
function stoneAt({ stone, mix }: Bed, reach: number, random: () => number): number | null {
  if (!mix) return stone[reach]
  let left = random()
  for (const { share, sizes } of mix[reach]) {
    if (left < share) return sizes && sizes[0] * (sizes[1] / sizes[0]) ** (left / share)
    left -= share
  }
  return null
}

/** Share of a creek's reach-days in which the stirring formula was past the stress it is trusted to. */
export function cappedShare(network: Network, days: readonly Flow[], bed: Bed): number {
  let capped = 0
  for (const flow of days)
    averageAlong(network, flow.shear, bed.span).forEach((shear, reach) => {
      if (shieldsOf(shear, bed.stone[reach]) > STIR_CAP) capped++
    })
  return capped / (days.length * network.reaches.length || 1)
}

/**
 * How much of the highest shear something would have to keep off a grain already in a crack, for it never to move:
 * 0 to 1 for each reach. It says nothing of whether there are cracks.
 */
export function shelterNeeded(
  { days, kind, viscosities }: Pick<StorageOptions, 'days' | 'kind' | 'viscosities'>,
  size: number,
): Float64Array {
  /** The pull over what moves the grain, at its highest. */
  const highest = new Float64Array(days[0]?.shear.length ?? 0)
  const seen = new Set<Flow>()
  days.forEach((flow, day) => {
    if (!viscosities && seen.has(flow)) return
    seen.add(flow)
    const threshold = criticalShear(size, viscosities ? { ...kind, viscosity: viscosities[day] } : kind)
    flow.shear.forEach((shear, reach) => (highest[reach] = Math.max(highest[reach], shear / threshold)))
  })
  return highest.map((ratio) => (ratio > 1 ? 1 - 1 / ratio : 0))
}
