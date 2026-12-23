import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { gainsOf, riverFlow, type Catchment } from './models'
import type { Station } from './model'
import { catchmentOf, doubtWords, fitWords, type StormFit } from './river'

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const fit = read('./data/storms.json') as StormFit
const { storms, model } = fit
const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)

/** The page's own model on a storm's rain: the mean of each day the storm was held to. */
function daysOf(storm: StormFit['storms'][number], shape: Catchment) {
  const station = { rain: storm.rain.map((mm, i) => [i + 1, mm]), forecast: { members: [] } } as unknown as Station
  const flow = riverFlow(station, shape).map(([, value]) => value)
  return storm.flow.map((_, i) => sum(flow.slice((storm.from + i) * 24, (storm.from + i + 1) * 24)) / 24)
}
// The same steps as scripts/corridor/storms.py.
const steps = (from: number, by: number, count: number) => Array.from({ length: count }, (_, i) => from * by ** i)
const gains = steps(1, 1.02, 350)
const hand = { keep: 26, loss: 1, wet: 0 }
const forms = {
  gain: [hand],
  keep: steps(6, 1.05, 58).map((keep) => ({ ...hand, keep })),
  wet: steps(2, 1.1, 57).map((wet) => ({ ...hand, wet })),
}

/** Fits a form to all storms but one at a time, and says how far off each was on the one it had not seen. */
function heldOut(shapes: (typeof hand)[]) {
  const all = shapes.map((shape) => {
    const units = storms.map((storm) => daysOf(storm, { ...shape, base: 0, gain: 1 }))
    const errors = storms.map((storm, i) =>
      gains.map(
        (gain) =>
          sum(units[i].map((unit, day) => Math.log((storm.before + gain * unit) / storm.flow[day]) ** 2)) /
          storm.flow.length,
      ),
    )
    return { shape, units, errors, totals: gains.map((_, g) => sum(errors.map((row) => row[g]))) }
  })
  const fitted = (without?: number) => {
    let least = { error: Infinity, g: 0, item: all[0] }
    for (const item of all)
      for (const [g, total] of item.totals.entries()) {
        const error = without === undefined ? total : total - item.errors[without][g]
        if (error < least.error) least = { error, g, item }
      }
    return least
  }
  const tries = storms.map((storm, i) => {
    const { g, item } = fitted(i)
    return {
      square: item.errors[i][g],
      ratio: Math.max(...item.units[i].map((unit) => storm.before + gains[g] * unit)) / Math.max(...storm.flow),
    }
  })
  const { g, item } = fitted()
  return {
    error: Math.sqrt(sum(tries.map(({ square }) => square)) / storms.length),
    ratios: tries.map(({ ratio }) => ratio),
    model: { ...item.shape, gain: gains[g] },
  }
}

describe('the river model', () => {
  const tried = { gain: heldOut(forms.gain), keep: heldOut(forms.keep), wet: heldOut(forms.wet) }

  it('was set on October to January storms alone, all of them over before the replay', () => {
    expect(storms.length).toBeGreaterThan(8)
    for (const { day, rain } of storms) {
      expect([10, 11, 12, 1]).toContain(Number(day.slice(5, 7)))
      expect(day >= '2012-12-01' && day < '2021-11-01', day).toBe(true)
      const most = Math.max(...rain.map((_, i) => sum(rain.slice(Math.max(0, i - 23), i + 1))))
      expect(most, day).toBeGreaterThanOrEqual(49.5)
    }
  })

  it('comes out the same when it is set again with the model the page runs', () => {
    for (const form of ['gain', 'keep', 'wet'] as const)
      expect(tried[form].error, form).toBeCloseTo(fit.errors[form], 2)
    const again = tried[fit.form].model
    for (const key of ['gain', 'keep', 'loss', 'wet'] as const) expect(again[key], key).toBeCloseTo(model[key], 1)
    // One more setting is worth it only if it cuts the error on unseen storms by a tenth.
    const second = Math.min(tried.keep.error, tried.wet.error)
    expect(fit.form !== 'gain').toBe(second <= 0.9 * tried.gain.error)
  })

  it('was as far off on each unseen storm as the page says, and no more trusted than that', () => {
    const { ratios } = tried[fit.form]
    ratios.forEach((ratio, i) => expect(ratio, storms[i].day).toBeCloseTo(storms[i].ratio, 2))
    const within = (times: number) =>
      ratios.filter((ratio) => ratio <= times && ratio >= 1 / times).length / ratios.length
    expect(fit.confidence).toBe(within(1.5) >= 0.8 ? 3 : within(2) >= 0.8 ? 2 : 1)
    expect(fitWords(fit)).toContain(`${storms.length} autumn and winter storms`)
    expect(fitWords(fit)).toContain(`from ${Math.min(...ratios).toFixed(1)} to ${Math.max(...ratios).toFixed(1)} times`)
    expect(doubtWords(fit)).toMatch(/up to \d+ times too low and \d+ times too high/)
  })

  it('spreads the runs evenly over those errors', () => {
    const { held } = catchmentOf(fit, 4)
    const spread = gainsOf(held!, 31)
    expect(new Set(spread).size).toBe(31)
    expect(Math.min(...spread)).toBeGreaterThanOrEqual(1 / held![held!.length - 1])
    expect(Math.max(...spread)).toBeLessThanOrEqual(1 / held![0])
    const middle = [...spread].sort((a, b) => a - b)[15]
    expect(middle).toBeCloseTo(1 / held![(held!.length - 1) / 2], 1)
  })
})
