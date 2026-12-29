/**
 * The messages between the WARS winter range worker and the page (`state/warsWinterRange.ts`).
 * Every ask carries the id the page's connection gives it, and every reply repeats it. Kept free of
 * DOM and network access, so the portable state module and the worker both import it.
 */
import type {
  WinterRangeCollection,
  WinterRangeCoverage,
  WinterRangeLegendEntry,
  WinterRangeOverlap,
  WinterRangePoint,
} from './warsWinterRangeCore'

export { WARS_WINTER_RANGE_PATH } from './warsData'

export type WarsWinterRangeMode = 'inline' | 'blob'

/** What the page asks, without the id its connection adds. */
export type WinterRangeAsk =
  | { type: 'load'; url: string; mode: WarsWinterRangeMode }
  | { type: 'overlap'; points: WinterRangePoint[] }

export type WinterRangeWorkerRequest = WinterRangeAsk & { id: number }

export type WinterRangeWorkerResponse =
  | {
      type: 'loaded'
      id: number
      /** The collection, or a blob URL of the file's text (`blob` mode). */
      data: WinterRangeCollection | string
      legend: WinterRangeLegendEntry[]
      coverage: WinterRangeCoverage
    }
  | { type: 'overlap'; id: number; overlap: WinterRangeOverlap | null }
  | { type: 'error'; id: number; stage: 'load' | 'overlap'; error: string }
