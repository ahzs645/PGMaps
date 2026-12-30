/**
 * Grains released into steady water, followed one by one to rest or out of the creek. Free of DOM access.
 *
 * Stops, restarts and reach ends are taken in the order they happen, with exponential waits, so there is no time step
 * to choose. Written from goldflow's docs/TRANSPORT.md (see `network.ts`), whose rates are uncalibrated.
 */
import { seededRandom } from '@/lib/seededRandom'
import { motionsIn, restartRate, trappedRestartRate, type GrainKind } from './grain'
import { pointOn, type Network } from './network'
import type { Flow } from './water'

/** A grain's state, as stored in a frame. */
export const STATES = ['unreleased', 'suspended', 'bedload', 'deposited', 'trapped', 'exited'] as const
export type State = (typeof STATES)[number]
export const UNRELEASED = 0
const SUSPENDED = 1
const BEDLOAD = 2
const DEPOSITED = 3
const TRAPPED = 4
export const EXITED = 5

export interface Release {
  kind: GrainKind
  /** Diameters in metres. Grains are shared equally among them. */
  sizes: readonly number[]
  count: number
  /** Seconds over which grains are let go. */
  window: number
  /** Reaches they start from, or null for every headwater. */
  sources: readonly number[] | null
}

export interface TransportOptions {
  /** Seconds. */
  duration: number
  frames: number
  deposition: boolean
  remobilization: boolean
  seed: number
}

export interface TransportRun {
  discharge: number
  /** Seconds at each frame, from 0. */
  times: Float64Array
  /** x then y, by frame then grain. */
  positions: Float32Array
  /** Index in `STATES`, by frame then grain. */
  states: Uint8Array
  /** Index in the release's sizes. */
  size: Uint8Array
  /** Metres travelled by the end. */
  travelled: Float32Array
  /** Times each grain came to rest. */
  stops: Uint16Array
  /** The reach each grain ended in. */
  reach: Uint16Array
  /** How far down that reach, metres. */
  offset: Float32Array
}

const wait = (random: () => number, rate: number) => (rate > 0 ? -Math.log(1 - random()) / rate : Infinity)

/** Sizes shared equally, any remainder to the first ones, then shuffled. */
export function shareSizes(count: number, sizes: number, random: () => number): Uint8Array {
  const share = Uint8Array.from({ length: count }, (_, index) => index % sizes)
  for (let index = count - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1))
    ;[share[index], share[other]] = [share[other], share[index]]
  }
  return share
}

export function runTransport(network: Network, flow: Flow, release: Release, options: TransportOptions): TransportRun {
  const { reaches, heads } = network
  const { count, sizes, kind, window } = release
  const { duration, deposition, remobilization } = options
  const random = seededRandom(options.seed)
  const frames = Math.max(2, options.frames)
  const times = Float64Array.from({ length: frames }, (_, frame) => (duration * frame) / (frames - 1))
  const motions = motionsIn(sizes, kind, flow)
  const sources = release.sources ?? heads
  const run: TransportRun = {
    discharge: flow.discharge,
    times,
    positions: new Float32Array(frames * count * 2),
    states: new Uint8Array(frames * count),
    size: shareSizes(count, sizes.length, random),
    travelled: new Float32Array(count),
    stops: new Uint16Array(count),
    reach: new Uint16Array(count),
    offset: new Float32Array(count),
  }
  for (let grain = 0; grain < count; grain++) {
    const inReach = motions[run.size[grain]]
    let reach = sources[Math.floor(random() * sources.length)]
    let offset = 0
    let state = UNRELEASED
    let time = random() * window
    let distance = 0
    let stops = 0
    let frame = 0
    const record = (until: number) => {
      for (; frame < frames && times[frame] < until; frame++) {
        const at = frame * count + grain
        // Moving grains are drawn where they are at the frame, not where they were at the last event.
        const moving = state === SUSPENDED || state === BEDLOAD
        const place = moving ? offset + inReach[reach].speed * (times[frame] - time) : offset
        const [x, y] = pointOn(reaches[reach], place)
        run.positions[at * 2] = x
        run.positions[at * 2 + 1] = y
        run.states[at] = state
      }
    }
    record(Math.max(time, Number.MIN_VALUE))
    while (time < duration && state !== EXITED) {
      const motion = inReach[reach]
      const { trap, length, downstream } = reaches[reach]
      const hold = 1 + 4 * trap
      if (state === DEPOSITED || state === TRAPPED) {
        const rate = !remobilization
          ? 0
          : state === DEPOSITED
            ? restartRate(motion) / hold
            : trappedRestartRate(motion) / hold
        const next = time + wait(random, rate)
        if (next >= duration) break
        record(next)
        time = next
        state = motion.suspended ? SUSPENDED : BEDLOAD
        continue
      }
      if (!motion.mobile) {
        // Water too weak to carry it: at rest at once, or waiting where nothing may settle.
        if (!deposition) {
          state = BEDLOAD
          break
        }
        state = random() < trap ? TRAPPED : DEPOSITED
        stops++
        continue
      }
      state = motion.suspended ? SUSPENDED : BEDLOAD
      const toEnd = (length - offset) / motion.speed
      const toStop = deposition ? wait(random, motion.stop * hold) : Infinity
      const step = Math.min(toEnd, toStop, duration - time)
      record(time + step)
      time += step
      distance += motion.speed * step
      offset += motion.speed * step
      if (step === toEnd) {
        if (downstream === -1) {
          state = EXITED
          offset = length
        } else {
          reach = downstream
          offset = 0
        }
      } else if (step === toStop) {
        state = random() < trap ? TRAPPED : DEPOSITED
        stops++
      }
    }
    record(Infinity)
    run.travelled[grain] = distance
    run.stops[grain] = stops
    run.reach[grain] = reach
    run.offset[grain] = offset
  }
  return run
}

export interface TransportSummary {
  /** Shares of all grains at the end, 0 to 1. */
  neverMoved: number
  restedAfterTravel: number
  moving: number
  exited: number
  unreleased: number
  /** Mean metres travelled, over every grain. */
  meanTravel: number
}

export function summarize(run: TransportRun): TransportSummary {
  const count = run.size.length
  const last = run.states.subarray(run.states.length - count)
  const summary = { neverMoved: 0, restedAfterTravel: 0, moving: 0, exited: 0, unreleased: 0, meanTravel: 0 }
  last.forEach((state, grain) => {
    const travelled = run.travelled[grain]
    summary.meanTravel += travelled
    if (state === UNRELEASED) summary.unreleased++
    else if (state === EXITED) summary.exited++
    else if (state === SUSPENDED || state === BEDLOAD) summary.moving++
    else if (travelled > 0) summary.restedAfterTravel++
    else summary.neverMoved++
  })
  for (const key of Object.keys(summary) as (keyof typeof summary)[]) summary[key] /= count || 1
  return summary
}

/** Grains in each state at each frame: `counts[state][frame]`. */
export function countsOverTime({ states, times, size }: TransportRun): number[][] {
  const counts = STATES.map(() => new Array<number>(times.length).fill(0))
  states.forEach((state, index) => counts[state][Math.floor(index / size.length)]++)
  return counts
}

/** Grains at rest in each reach at the end, of one size or of all. */
export function restingByReach(run: TransportRun, reaches: number, size: number | null): Uint32Array {
  const found = new Uint32Array(reaches)
  const count = run.size.length
  const last = run.states.length - count
  for (let grain = 0; grain < count; grain++) {
    const state = run.states[last + grain]
    if ((state === DEPOSITED || state === TRAPPED) && (size === null || run.size[grain] === size))
      found[run.reach[grain]]++
  }
  return found
}

/** Mean travel and share gone, by size. */
export function travelBySize(run: TransportRun, sizes: number) {
  const rows = Array.from({ length: sizes }, () => ({ count: 0, travel: 0, exited: 0, stops: 0 }))
  const last = run.states.length - run.size.length
  run.size.forEach((size, grain) => {
    const row = rows[size]
    row.count++
    row.travel += run.travelled[grain]
    row.stops += run.stops[grain]
    if (run.states[last + grain] === EXITED) row.exited++
  })
  return rows.map(({ count, travel, exited, stops }) => ({
    count,
    meanTravel: count ? travel / count : 0,
    exited: count ? exited / count : 0,
    meanStops: count ? stops / count : 0,
  }))
}
