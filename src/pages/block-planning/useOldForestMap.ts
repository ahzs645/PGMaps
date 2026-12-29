import { useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { drawingDisagrees, type OldForestDrawing } from './oldForest/drawing'
import type { Plan } from './plan'
import { oldForestCurrent, type OldForestYear } from './records'
import { drawWanted, oldForestDrawAtom, oldForestDrawingAtom, type OldForestDrawState } from './state/oldForest'

export interface OldForestMap {
  /** The shapes on the map. They stay up while the next schedule or year is drawn. */
  drawing: OldForestDrawing | null
  /** The schedule and year being drawn while the map still shows `drawing`, with the worker's progress. */
  pending: { schedule: string; year: number; progress: string } | null
  /** Why nothing is drawn (layer on but no current record, a failed or stopped draw); null otherwise. */
  note: string | null
  /** Where the drawing's figures differ from the record's (`drawingDisagrees`). */
  disagrees: string | null
}

const OFF: OldForestMap = { drawing: null, pending: null, note: null, disagrees: null }

/** What the hook reads while nothing is asked. */
const NOT_ASKED = Atom.make(AsyncResult.initial<OldForestDrawState, never>()).pipe(
  Atom.withLabel('block-planning:old-forest-not-asked'),
)

/**
 * The old forest map layer for the schedule and year on the map. Asked of the page's old forest
 * worker only while the layer is on and the record is current; the shapes come from the worker's
 * own run of the calculation. A new year or schedule keeps the last drawing up until the next has
 * come back, then swaps it in one render. Session only: nothing is written to the plan.
 */
export function useOldForestMap(plan: Plan, shown: { schedule: string; year: number }, on: boolean): OldForestMap {
  const record = plan.checks?.oldForest
  const current = !!record && oldForestCurrent(plan)
  const drawing = useAtomValue(oldForestDrawingAtom)
  const wanted = on && current && record ? drawWanted(record.key, shown.schedule, shown.year) : null
  const drawnKey = drawing ? drawWanted(drawing.key, drawing.schedule, drawing.year) : null
  // Asked only while wanted and not yet drawn: the layer off, or the drawing up, asks nothing.
  const asking = wanted && wanted !== drawnKey ? wanted : null
  const draw = Option.getOrNull(AsyncResult.value(useAtomValue(asking ? oldForestDrawAtom(asking) : NOT_ASKED)))
  const pending =
    asking && draw?.status === 'drawing'
      ? { schedule: draw.schedule, year: draw.year, progress: draw.progress }
      : asking && !draw
        ? { schedule: shown.schedule, year: shown.year, progress: `Drawing old forest for ${shown.year}…` }
        : null
  const failure =
    asking && draw?.status === 'stopped'
      ? 'Drawing stopped. Turn the layer off and on to draw it again.'
      : asking && draw?.status === 'failed'
        ? `The old forest map could not be drawn: ${draw.error}`
        : null

  if (!on) return OFF
  if (!record) return { ...OFF, note: 'Calculate old and old interior forest (Compare) to draw it.' }
  if (!current) return { ...OFF, note: 'The old forest record is out of date. Calculate again to draw it.' }
  const recordYear = (unit: string): OldForestYear | undefined => {
    if (!drawing) return undefined
    const runs = record.pool?.find((u) => u.unit === unit)?.schedules ?? record.schedules
    return runs.find((s) => s.schedule === drawing.schedule)?.years.find((y) => y.year === drawing.year)
  }
  const shownDrawing = drawing && drawing.key === record.key ? drawing : null
  return {
    drawing: shownDrawing,
    pending,
    note: failure,
    disagrees: shownDrawing ? drawingDisagrees(shownDrawing, record.readOn, recordYear) : null,
  }
}
