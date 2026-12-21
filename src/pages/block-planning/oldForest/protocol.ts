/**
 * What the old forest worker (`oldForest.worker.ts`) is asked and answers. Portable: the page's state
 * (`state/oldForest.ts`) reads these types without reaching the worker's own module.
 */
import type { Plan } from '../plan'
import type { OldForestRecord } from '../records'
import type { OldForestDrawing } from './drawing'
import type { MackenzieOldForestRecord } from './mackenzieRecord'

/**
 * `calculate` runs Objectives A and B for every schedule and makes the record. `draw` runs the same
 * calculation for one schedule and year with the map's shapes (`drawing.ts`), on the same reads and
 * prepared units; it is asked only while the map layer is on, so a calculation without it costs
 * what it did. Each message carries an id its replies repeat.
 */
export type OldForestAsk =
  | { kind: 'calculate'; id: number; plan: Plan; key: string; ranOn: string }
  | { kind: 'draw'; id: number; plan: Plan; key: string; ranOn: string; schedule: string; year: number }
  | { kind: 'mackenzie'; id: number; plan: Plan; key: string; ranOn: string }
export type OldForestReply = {
  id: number
  progress?: string
  record?: OldForestRecord
  mackenzie?: MackenzieOldForestRecord
  drawing?: OldForestDrawing
  /** A draw a newer one replaced before it started. */
  superseded?: boolean
  error?: string
}
