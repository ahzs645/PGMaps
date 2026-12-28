import type { Sample } from './intervals'
import { METALS, type Assay } from './sites'

/** How each metal is classed and searched, in the order of `METALS`, in parts per million. */
const SCALES = [
  { breaks: [0.02, 0.1, 0.5, 2], cutoffs: [0.1, 0.5, 1, 3, 10], usual: 0.5 },
  { breaks: [0.5, 2, 10, 50], cutoffs: [5, 20, 50, 100, 300], usual: 20 },
  { breaks: [50, 200, 1000, 5000], cutoffs: [500, 1000, 2000, 5000, 10_000], usual: 2000 },
  { breaks: [2, 10, 50, 200], cutoffs: [50, 100, 200, 500], usual: 200 },
  { breaks: [100, 500, 2000, 10_000], cutoffs: [1000, 5000, 10_000, 30_000], usual: 5000 },
  { breaks: [10, 50, 500, 5000], cutoffs: [1000, 5000, 10_000, 30_000], usual: 5000 },
] as const satisfies Record<number, { breaks: readonly number[]; cutoffs: readonly number[]; usual: number }>

export const scaleOf = (metal: number) => SCALES[metal]

const PPM_PER_PERCENT = 10_000
const PERCENT_FROM_PPM = 1000
/** Gold and silver are quoted in parts per million (grams per tonne) however rich. */
const PRECIOUS = new Set<string>(['Au', 'Ag'])
const amount = new Intl.NumberFormat('en-CA', { maximumSignificantDigits: 3 })

export const NOT_DETECTED = 'Not detected'
export const NOT_ASSAYED = 'Not assayed'

const isPercent = (metal: number, ppm: number) => ppm >= PERCENT_FROM_PPM && !PRECIOUS.has(METALS[metal].column)

/** A grade as geologists write it. The page's 0 is a result too low to measure, never "0 ppm". */
export function formatGrade(metal: number, ppm: number): string {
  if (ppm === 0) return NOT_DETECTED
  return isPercent(metal, ppm) ? `${amount.format(ppm / PPM_PER_PERCENT)}%` : `${amount.format(ppm)} ppm`
}

/** Class 0 is not detected; 1 to 5 rise with the metal's `breaks`. */
export const gradeClass = (metal: number, ppm: number) =>
  ppm === 0 ? 0 : 1 + SCALES[metal].breaks.filter((least) => ppm >= least).length

/** The names of classes 1 to 5. */
export function classLabels(metal: number): string[] {
  const { breaks } = SCALES[metal]
  return [
    `Under ${formatGrade(metal, breaks[0])}`,
    ...breaks.slice(0, -1).map((least, index) => {
      const next = breaks[index + 1]
      const sameUnit = isPercent(metal, least) === isPercent(metal, next)
      const low = formatGrade(metal, least)
      return `${sameUnit ? low.replace(/%| ppm/, '') : low} to ${formatGrade(metal, next)}`
    }),
    `${formatGrade(metal, breaks[breaks.length - 1])} or more`,
  ]
}

/** One metal's results down a hole, without the samples not assayed for it. */
export const samplesOf = (assays: readonly Assay[], metal: number): Sample[] =>
  assays.flatMap(({ from, to, values }) => {
    const value = values[metal]
    return value === null || to <= from ? [] : [{ from, to, value }]
  })

const COPPER = METALS.findIndex(({ column }) => column === 'Cu')
/** The metal last chosen where there are assays for it, else copper, else whichever there is. */
export const metalToShow = (chosen: number | null, available: readonly number[]): number | null =>
  [chosen, COPPER].find((metal) => metal !== null && available.includes(metal)) ?? available[0] ?? null
