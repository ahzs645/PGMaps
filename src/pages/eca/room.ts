/** How much more clearing fits under a percentage, when a block that does not fit would, and a plan's schedules side by side. */
import { estimate, exceeds, footprint, HISTORY_YEAR, type Basin, type Planned, type PlannedCut } from './model'

export interface Limit {
  limit: number
  /** Reaching the percentage is already too much. */
  strict: boolean
}
export interface Scenario {
  basin: Basin
  settings: { years: number; fire: number }
  /** The block or the hectares typed in, cleared in the year assessed. */
  proposal: number
  mapped?: ReturnType<typeof footprint>
  planned: readonly Planned[]
}

/** The years that matter to clearing in `from`: until it has recovered, or the last planned cut has gone in. */
const span = ({ settings, planned }: Pick<Scenario, 'settings' | 'planned'>, from: number) =>
  Array.from({ length: Math.max(settings.years, ...planned.map((cut) => cut.year - from + 1)) }, (_, i) => i)

const at = ({ basin, settings, proposal, mapped, planned }: Scenario, from: number, offset: number) =>
  estimate(basin, settings.years, settings.fire, proposal, offset, mapped, from, planned)

/** Whether clearing in `from` keeps the basin inside the limit then and every year after. */
const fits = (scenario: Scenario, from: number, { limit, strict }: Limit) =>
  span(scenario, from).every((offset) => !exceeds(at(scenario, from, offset).percent, limit, strict))

export interface Room {
  /** Hectares of recovered ground that could still be cleared in the year assessed. Below zero, the hectares over. */
  ha: number
  /** The first year this clearing would fit, when it does not fit in the year assessed. Null when none is found. */
  fitsFrom?: number | null
  /** Over the limit already, without this clearing. */
  already: boolean
}
/** Clearing recovers as the years pass, so a cut planned later is weighed against what is left of this one by then. */
export function roomUnder(scenario: Scenario, year: number, limit: Limit): Room {
  const { basin, settings } = scenario
  const allowed = (basin.ha * limit.limit) / 100
  const ha = Math.min(
    ...span(scenario, year)
      .filter((offset) => offset < settings.years)
      .map((offset) => (allowed - at(scenario, year, offset).after) / (1 - offset / settings.years)),
  )
  const without = { ...scenario, proposal: 0, mapped: undefined }
  const already = !fits(without, year, limit)
  if (fits(scenario, year, limit)) return { ha: Math.max(0, ha), already }
  // Everything standing today has recovered after two full recoveries, so a clearing that fits by then has been found.
  for (let from = year + 1; from <= year + 2 * settings.years; from++)
    if (fits(scenario, from, limit)) return { ha: Math.min(0, ha), fitsFrom: from, already }
  return { ha: Math.min(0, ha), fitsFrom: null, already }
}

export interface PlanSchedule {
  id: string
  name: string
  cuts: PlannedCut[]
}
export interface ScheduleOutlook {
  id: string
  name: string
  /** The schedule's cuts that fall in the basin, and their hectares there. */
  cuts: number
  ha: number
  years: { year: number; percent: number }[]
  highest: { year: number; percent: number }
}
/** The basin's ECA each year under every schedule of the plan, over the same years. */
export function compareSchedules(
  basin: Basin,
  settings: Scenario['settings'],
  schedules: readonly PlanSchedule[],
): ScheduleOutlook[] {
  // Schedules mostly move the same shapes to other years, so each shape is measured once.
  const measured = new Map<PlannedCut['geometry'], ReturnType<typeof footprint>>()
  const inBasin = (cut: PlannedCut) => {
    if (!measured.has(cut.geometry)) measured.set(cut.geometry, footprint(basin, cut.geometry))
    return measured.get(cut.geometry)!
  }
  const plans = schedules.map((s) => ({
    ...s,
    cuts: s.cuts.map((cut): Planned => ({ ...cut, ...inBasin(cut) })).filter((cut) => cut.ha > 0),
  }))
  const last = Math.max(HISTORY_YEAR, ...plans.flatMap((s) => s.cuts.map((cut) => cut.year)))
  const length = last - HISTORY_YEAR + Math.ceil(settings.years / 2) + 1
  return plans.map(({ id, name, cuts }) => {
    const years = Array.from({ length }, (_, offset) => ({
      year: HISTORY_YEAR + offset,
      percent: estimate(basin, settings.years, settings.fire, 0, offset, undefined, HISTORY_YEAR, cuts).percent,
    }))
    return {
      id,
      name,
      cuts: cuts.length,
      ha: cuts.reduce((sum, cut) => sum + cut.ha, 0),
      years,
      highest: years.reduce((most, y) => (y.percent > most.percent + 1e-9 ? y : most)),
    }
  })
}
