import { reading, windAt, type Height, type Sample } from './weather'

export type Aircraft = {
  id: string
  brand: string
  model: string
  weightG: number | null
  weightQualifier: 'listed' | 'under' | 'approx'
  minutes: number | null
  windMs: number | null
  minC: number | null
  maxC: number | null
  source: string
  note: string
}

export type Limits = Pick<Aircraft, 'windMs' | 'minC' | 'maxC'> & {
  rainMm: number | null
  visibilityKm: number | null
  kp: number | null
}
export const manual: Limits = { windMs: null, minC: null, maxC: null, rainMm: null, visibilityKm: null, kp: null }

export function effectiveLimits(model: Aircraft | undefined, user: Limits): Limits {
  function stricter(key: 'windMs' | 'minC' | 'maxC') {
    const rating = model?.[key],
      custom = user[key]
    if (rating == null) return custom
    if (custom === null) return rating
    return key === 'minC' ? Math.max(rating, custom) : Math.min(rating, custom)
  }
  return { ...user, windMs: stricter('windMs'), minC: stricter('minC'), maxC: stricter('maxC') }
}

export function compareWeather(sample: Sample, hour: number, height: Height, limits: Limits, kp: number | null) {
  const exceeded: string[] = [],
    unknown: string[] = []
  function check(label: string, value: number | null, threshold: number | null, minimum = false) {
    if (threshold === null) return
    if (value === null) unknown.push(label)
    else if (minimum ? value < threshold : value > threshold) exceeded.push(label)
  }
  check('wind at ' + height + ' m', windAt(sample, hour, height).speed, limits.windMs)
  if (height !== 10) check('wind at 10 m', reading(sample, 'wind_speed_10m', hour), limits.windMs)
  check('gusts at 10 m', reading(sample, 'wind_gusts_10m', hour), limits.windMs)
  const temp = reading(sample, 'temperature_2m', hour)
  check('minimum temperature', temp, limits.minC, true)
  check('maximum temperature', temp, limits.maxC)
  check('precipitation', reading(sample, 'precipitation', hour), limits.rainMm)
  const visibility = reading(sample, 'visibility', hour)
  check('visibility', visibility === null ? null : visibility / 1000, limits.visibilityKm, true)
  check('Kp', kp, limits.kp)
  const configured = Object.values(limits).some((v) => v !== null)
  return { configured, exceeded, unknown, matches: configured && !exceeded.length && !unknown.length }
}

// These are sample times, not the start and end of a guaranteed flight window.
export function matchingHours(times: number[], matches: boolean[], now: number) {
  const runs: { first: number; last: number }[] = []
  times.forEach((stamp, i) => {
    if (!matches[i] || stamp < now) return
    const last = runs.at(-1)
    if (last && last.last === i - 1 && stamp - times[i - 1] === 3600) last.last = i
    else runs.push({ first: i, last: i })
  })
  return runs
}

export function endurance(minutes: number | null, packs: number, reserve: number, loss: number) {
  if (
    minutes === null ||
    !Number.isFinite(minutes) ||
    minutes <= 0 ||
    !Number.isInteger(packs) ||
    packs <= 0 ||
    !(reserve >= 0 && reserve <= 100 && loss >= 0 && loss <= 100)
  )
    return null
  const perPack = minutes * (1 - loss / 100) * (1 - reserve / 100)
  return { perPack, total: perPack * packs }
}
