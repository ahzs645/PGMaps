import record from '../catalogue/current-checks.json'
import type { Pack } from './contract'
import { parseCurrentChecks, windowOf } from './currentChecks'

/** The checks bundled with the library (`catalogue/current-checks.json`). */
export const CURRENT_CHECKS = parseCurrentChecks(record)

/**
 * The dates a release assesses: its stored window, extended for a current release to the last
 * day a check found its sources unchanged. Every place that asks whether a release covers a date
 * reads this, never `pack.coverage` alone, so the engine and the planner always agree.
 */
export const releaseWindow = (pack: Pick<Pack, 'id' | 'version' | 'coverage' | 'historical'>) =>
  windowOf(pack, CURRENT_CHECKS)
