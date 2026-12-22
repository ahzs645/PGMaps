import assumed from '../catalogue/assumed-current.json'
import record from '../catalogue/current-checks.json'
import type { Pack } from './contract'
import { assumptionOf, parseCurrentChecks, windowOf } from './currentChecks'

/** The checks bundled with the library (`catalogue/current-checks.json`). */
export const CURRENT_CHECKS = parseCurrentChecks(record)

/**
 * The dates a release assesses: its stored window, extended for a current release to the last
 * day a check found its sources unchanged. Whether a release assesses a date is `dateStanding`,
 * never `pack.coverage` alone, so the engine and the planner always agree.
 */
export const releaseWindow = (pack: Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>) =>
  windowOf(pack, CURRENT_CHECKS)

type Release = Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>

/** The assumption a current release is read on after its window, or null where none holds (`assumptionOf`). */
export const releaseAssumption = (pack: Release) => assumptionOf(pack, CURRENT_CHECKS, assumed.releases)

/**
 * How a release stands on a date: `checked` inside its window, `assumed` after it on the owner's
 * assumption that the law has not changed since, else `before` or `after`, when it assesses nothing.
 */
export function dateStanding(pack: Release, date: string): 'before' | 'checked' | 'assumed' | 'after' {
  const window = releaseWindow(pack)
  if (date < window.from) return 'before'
  if (date <= window.through) return 'checked'
  return releaseAssumption(pack) ? 'assumed' : 'after'
}
