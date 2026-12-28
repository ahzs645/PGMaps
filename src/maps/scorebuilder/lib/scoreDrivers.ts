import type { ScoredBoundaryRegion, ScoreMetricKey } from '../types'
import { equationTerms, formatShare, type EquationModel, type EquationTerm } from './equationModel'
import { contributionUnit, directedReading } from './termContributions'

export interface ScoreDriver {
  key: ScoreMetricKey
  label: string
  fullLabel: string
  /** The metric with the direction that raises the score: "Low food risk". */
  intentLabel: string
  term: EquationTerm
  /**
   * Score points where the score is the sum of its parts; otherwise the percentage of everything
   * that sets the area apart from the average area, below 0 when the metric pulls it down.
   */
  amount: number
  /** The amount as shown, sign and unit included. */
  text: string
  /** How high the area sits on the metric, 0 to 100, in the direction that raises the score. */
  reading: number
  /** What a full reading would still add, in the amount's unit; `null` where that is not a sum. */
  room: number | null
}

/** What moved an area's score, the strongest first; `smallest` 0 keeps the metrics that moved nothing. */
export function getScoreDrivers(
  region: ScoredBoundaryRegion,
  model: EquationModel,
  limit?: number,
  smallest = 0.05,
): ScoreDriver[] {
  const terms = equationTerms(model)
  const unit = contributionUnit(model)
  const total = terms.reduce((sum, { metric }) => sum + Math.abs(region.contributions[metric.key] ?? 0), 0)
  const drivers = terms.map((term): ScoreDriver => {
    const { metric, effect, share } = term
    const part = region.contributions[metric.key] ?? 0
    const amount = unit === 'points' ? part * 100 : total > 0 ? (part / total) * 100 : 0
    return {
      key: metric.key,
      label: metric.shortLabel,
      fullLabel: metric.label,
      intentLabel: effect.raises === -1 ? `Low ${lowerFirst(metric.shortLabel)}` : metric.shortLabel,
      term,
      amount,
      text: formatDriverAmount(model, amount),
      reading: directedReading(term, region.normalizedMetrics[metric.key] ?? 0) * 100,
      room: model.method === 'additive' && share !== null ? Math.max(0, share * 100 - amount) : null,
    }
  })
  const strongest = drivers
    .filter((driver) => Math.abs(driver.amount) >= smallest)
    .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
  return limit === undefined ? strongest : strongest.slice(0, limit)
}

/** Lower-cases a leading word, not an abbreviation: "CIMD composite" stays as it is. */
export function lowerFirst(label: string): string {
  return /^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label
}

export function formatDriverAmount(model: Pick<EquationModel, 'method'>, amount: number): string {
  const sign = amount >= 0 ? '+' : '−'
  return contributionUnit(model) === 'points'
    ? `${sign}${Math.abs(amount).toFixed(1)} pts`
    : `${sign}${formatShare(Math.abs(amount) / 100)}`
}

/** What the amounts are of, as a sentence under a list of drivers. */
export function driverUnitNote(model: Pick<EquationModel, 'method'>): string {
  return contributionUnit(model) === 'points'
    ? 'Points out of 100; they add up to the score.'
    : 'Share of what sets this area apart from the average area. The score itself is a rank, so it has no points to add up.'
}

export function driverSummary(drivers: readonly ScoreDriver[]): string {
  return drivers.map((driver) => `${driver.intentLabel} ${driver.text}`).join(', ')
}
