/** The Coldwater's rain model as earlier storms set it, how far off it was on them, and the words for both. */
import { valueAt, type WatchSample } from '@pgmaps/geo-toolkit/calculations/watch'
import { clock, type TwinSite } from './model'
import type { Catchment } from './models'

/** `scripts/corridor/storms.py` writes this. Its header holds the rule, which was set down before it was run. */
export interface StormFit {
  model: { gain: number; keep: number; loss: number; wet: number }
  form: 'gain' | 'keep' | 'wet'
  /** Root mean square error, in logs, of each form on the storms it had not seen. */
  errors: Record<'gain' | 'keep' | 'wet', number>
  /** Out of 4, by the rule in the script. */
  confidence: 1 | 2 | 3
  storms: {
    /** First day of the storm. */
    day: string
    /** The run starts here, at the gauge's mean flow of the day `before` it. */
    start: string
    before: number
    /** Millimetres in each hour from the start. */
    rain: number[]
    /** Whole days from the start to the first one held to the gauge, and the gauge's mean flow from that day on. */
    from: number
    flow: number[]
    /** Highest day of the model over the gauge's, with the model set on the other storms. */
    ratio: number
  }[]
  left: [day: string, why: string][]
}

/** The tank for a run that starts at the flow the gauge had the day before. */
export const catchmentOf = ({ model, storms }: StormFit, before: number): Catchment => ({
  ...model,
  base: before,
  held: storms.map(({ ratio }) => ratio).sort((a, b) => a - b),
})

const times = (value: number) => (value < 10 ? value.toFixed(1) : value.toFixed(0))
/** How the model was set and how far off it usually is, in one sentence. */
export function fitWords({ storms }: StormFit): string {
  const held = storms.map(({ ratio }) => ratio).sort((a, b) => a - b)
  const middle = (held[(held.length - 1) >> 1] + held[held.length >> 1]) / 2
  const years = storms.map(({ day }) => day.slice(0, 4))
  return `The river model was set on ${storms.length} autumn and winter storms from ${years[0]} to ${years[years.length - 1]}; tried on each storm it had not seen, its highest day was ${times(middle)} times the gauge's in the middle case, and anywhere from ${times(held[0])} to ${times(held[held.length - 1])} times.`
}
/** The same as a short warning. */
export const doubtWords = ({ storms }: StormFit) => {
  const held = storms.map(({ ratio }) => ratio)
  return `on earlier storms the river model was up to ${(1 / Math.min(...held)).toFixed(0)} times too low and ${Math.max(...held).toFixed(0)} times too high`
}

/** What the gauge went on to do, against the outlook's mean for the same day. */
export function gaugeWords(
  site: Pick<TwinSite, 'now' | 'zone'>,
  gauge: readonly WatchSample[],
  outlook: readonly WatchSample[],
): string {
  // Each day stands at its noon. Only whole days ahead can be compared.
  const [noon, most] = gauge.filter(([time]) => time > 12).reduce((a, b) => (b[1] > a[1] ? b : a))
  const hours = Array.from({ length: 24 }, (_, i) => valueAt(outlook, noon - 11 + i))
  const mean = hours.reduce((sum, value) => sum + value, 0) / 24
  return `The gauge went on to average ${most.toFixed(0)} m³/s on ${clock(site as TwinSite, noon, 'day')}, its highest day here. The outlook has ${mean.toFixed(0)} for that day.`
}
