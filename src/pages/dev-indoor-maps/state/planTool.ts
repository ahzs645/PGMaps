import { Atom } from 'effect/reactivity'
import type { PlanSeed } from '../planDraft'
import type { Corner } from '../planOutline'
import type { XY } from '../walking'

/** What is open in the campus plan's step, what is chosen there, and what the next tap on the map does. */
export interface PlanTool {
  /** The map on show, by its id in `planMaps`. */
  map: string
  /** The feature that is chosen, or else the building. */
  id?: string
  building?: string
  corner?: Corner
  /** The panel lists the buildings rather than what the maps show. */
  buildings?: true
  /** The panel shows the kinds to add. */
  adding?: true
  /** A tap adds a point of this sort, or takes the chosen one there. */
  tap?: { add: PlanSeed } | 'move'
  /** A line or an area half drawn. */
  draw?: { seed: PlanSeed; shape: 'line' | 'area'; points: XY[] }
  /** Rows of the legend that are switched off. */
  hidden: readonly string[]
  /** Goes up when the map should be brought into view again. */
  show: number
  /** What was wrong in the last file opened. `rest` brings in what is in order. */
  faults?: { name: string; list: readonly string[]; count: number; rest: () => void }
}
export const planToolAtom = Atom.make<PlanTool>({ map: 'concept', hidden: [], show: 0 }).pipe(
  Atom.keepAlive,
  Atom.withLabel('indoor-maps:plan-tool'),
)
/** The tool with nothing chosen or half drawn. */
export const letGo = ({ map, hidden, show, buildings }: PlanTool): PlanTool => ({ map, hidden, show, buildings })
