import { int, list, strictObject, text } from '@/lib/jsonGuards'

export interface StandObservation {
  year: number
  age: number
  source: string
  curve: { age: number; volume: number }[]
  history: { year: number; note: string }[]
}

/** Delay is measured to the next activity. Only the final treatment replaces the stand. */
export interface Treatment {
  name: string
  delay: number
  minAge: number
  removePercent: number
}

export const MAX_TREATMENTS = 10
export type StandWindow = { first: number; last: number }

export function parseStand(raw: unknown, at: string): StandObservation {
  const s = strictObject(raw, at, ['year', 'age', 'source', 'curve', 'history'])
  const year = int(s.year, at + ' observation year', 1600, 2250)
  const curve = list(s.curve, at + ' curve', 500).map((point, i) => {
    const label = at + ' curve row ' + (i + 1)
    const p = strictObject(point, label, ['age', 'volume'])
    if (typeof p.volume !== 'number' || !Number.isFinite(p.volume) || p.volume < 0 || p.volume > 100000)
      throw Error(label + ' needs a volume from 0 to 100,000 m³/ha.')
    return { age: int(p.age, label + ' age', 0, 2000), volume: p.volume }
  })
  if (curve.length === 1 || curve.some((p, i) => i > 0 && p.age <= curve[i - 1].age))
    throw Error(at + ' curve needs two or more rows in strictly increasing age order, or leave it empty.')
  return {
    year,
    age: int(s.age, at + ' age', 0, 2000),
    source: text(s.source, at + ' source', 500),
    curve,
    history: list(s.history, at + ' history', 200).map((event, i) => {
      const label = at + ' history row ' + (i + 1)
      const e = strictObject(event, label, ['year', 'note'])
      return { year: int(e.year, label + ' year', 1600, year), note: text(e.note, label + ' note', 500) }
    }),
  }
}

export function parseTreatments(raw: unknown, at: string): Treatment[] {
  return list(raw, at + ' treatments', MAX_TREATMENTS, 1).map((item, i, a) => {
    const label = at + ' treatment ' + (i + 1)
    const t = strictObject(item, label, ['name', 'delay', 'minAge', 'removePercent'])
    const final = i === a.length - 1
    return {
      name: text(t.name, label + ' name', 80),
      delay: int(t.delay, label + ' years to next', final ? 0 : 1, final ? 0 : 200),
      minAge: int(t.minAge, label + ' minimum age', 0, 2000),
      removePercent: int(t.removePercent, label + ' removal', final ? 100 : 1, final ? 100 : 99),
    }
  })
}

export const duration = (stages: Treatment[]) => stages.reduce((sum, t) => sum + t.delay, 0)

/** The optional local yield table supplies both volume and its unit, m³/ha. No extrapolation. */
export function volumeAtAge(curve: StandObservation['curve'], age: number): number | null {
  const i = curve.findIndex((p) => p.age >= age)
  if (i < 0) return null
  const next = curve[i]
  if (age === next.age) return next.volume
  if (i === 0) return null
  const last = curve[i - 1]
  return last.volume + ((age - last.age) / (next.age - last.age)) * (next.volume - last.volume)
}

export const finalCut: Treatment = { name: 'Final cut', delay: 0, minAge: 0, removePercent: 100 }

/**
 * The plan's year is the stand-replacing cut. Followers move that year and all its preceding
 * treatments. Screen every step before calculating removals so an ineligible sequence has no
 * partial effects. An observation is optional unless a minimum age needs to be checked.
 */
export function evaluateTreatments(
  horizon: StandWindow,
  stand: StandObservation | undefined,
  finalYear: number,
  stages: Treatment[],
) {
  let year = finalYear - duration(stages)
  const steps = stages.map((t) => {
    const due = year
    year += t.delay
    const age = stand && due >= stand.year ? stand.age + due - stand.year : null
    const reason =
      due < horizon.first || due > horizon.last
        ? `Outside ${horizon.first}–${horizon.last}`
        : stand && due < stand.year
          ? 'Before the stand observation'
          : t.minAge && age === null
            ? 'Needs a stand age'
            : age !== null && age < t.minAge
              ? `Age ${age} is below ${t.minAge}`
              : null
    return { ...t, year: due, age, reason }
  })
  const failed = steps.find((step) => step.reason)
  let fraction = 1
  return {
    reason: failed ? `${failed.name} in ${failed.year} · ${failed.reason}` : null,
    steps: steps.map((s) => {
      const volume = stand && s.age !== null ? volumeAtAge(stand.curve, s.age) : null
      const before = volume === null ? null : volume * fraction
      const removed = failed || before === null ? null : (before * s.removePercent) / 100
      if (!failed) fraction *= 1 - s.removePercent / 100
      return { ...s, before, removed, fraction }
    }),
  }
}

export type TreatmentRun = ReturnType<typeof evaluateTreatments>

/** At year-end the partial entries have reduced the curve proportionally. The final cut resets
 * cohort age to zero. Missing observations and values outside the curve remain unknown. */
export function standAt(stand: StandObservation, year: number, run?: TreatmentRun) {
  if (year < stand.year) return { age: null, volume: null }
  const step = !run || run.reason ? undefined : run.steps.filter((s) => s.year <= year).at(-1)
  const reset = step && step.removePercent === 100
  const age = reset ? year - step.year : stand.age + year - stand.year
  const potential = volumeAtAge(stand.curve, age)
  return { age, volume: potential === null ? null : potential * (reset ? 1 : (step?.fraction ?? 1)) }
}

/** Accept two columns copied from a sheet, including tabs or a single comma. */
export function readStandText(
  observation: Pick<StandObservation, 'year' | 'age' | 'source'>,
  curveText: string,
  historyText: string,
): StandObservation {
  const lines = (s: string) =>
    s
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
  const curve = lines(curveText).map((line, i) => {
    const match = /^(\d+)(?:\s*,\s*|\s+)(\d+(?:\.\d+)?)$/.exec(line)
    if (!match) throw Error(`Curve row ${i + 1} needs an age and volume in m³/ha.`)
    return { age: Number(match[1]), volume: Number(match[2]) }
  })
  const history = lines(historyText).map((line, i) => {
    const match = /^(\d{4})(?:\s*,\s*|\s+)(.+)$/.exec(line)
    if (!match) throw Error(`History row ${i + 1} needs a year and a note.`)
    return { year: Number(match[1]), note: match[2] }
  })
  return parseStand({ ...observation, curve, history }, 'Stand')
}
