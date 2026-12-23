import type { PlanRoad } from '@/lib/forestry/planRoad'
import type { Plan } from '../plan'
import type { AnalysisState } from '../usePlanAnalysis'
import type { BlockPlanningExport } from '../exports'

export type Drawing = 'block' | 'shape' | 'disturbance'
export type ImportKind = 'blocks' | 'baseline' | 'zones' | 'unit'

/** The review step's sections that a link can open. */
export const REVIEW_SECTIONS = ['landscape', 'block', 'crossings', 'fsp', 'records', 'ground'] as const
export type ReviewSection = (typeof REVIEW_SECTIONS)[number]

/** What every step editor is handed by the page. Edits go through `edit` and nothing else. */
export interface StepProps {
  onHistoryOpenChange?: (open: boolean) => void
  plan: Plan
  /** Roads designed for the project: drawn and read, never edited here. */
  roads: PlanRoad[]
  /** The review section the page was opened at. */
  reviewSection?: ReviewSection
  edit: (change: (plan: Plan) => Plan) => void
  selectedBlock: string | null
  selectBlock: (id: string | null) => void
  drawing: Drawing | null
  startDrawing: (kind: Drawing) => void
  importFiles: (kind: ImportKind, files: File[]) => void
  /** The schedule and year on the map. */
  shown: { schedule: string; year: number }
  setShown: (shown: { schedule?: string; year?: number }) => void
  analysis: AnalysisState
  /** The patch size lit on the map, smallest first from 0. */
  sizeClass: number | null
  setSizeClass: (index: number | null) => void
  /** Whether the old forest layer is drawn on the map (session only, never in the plan). */
  oldForestMapOn: boolean
  setOldForestMapOn: (on: boolean) => void
  /** Runs a planner command (open a file, the sample) from inside a step. */
  onCommand: (id: 'open' | 'openSample') => void
  /** Opens Save & export on one output (the drafted requests from *Records to get*). */
  openExport?: (output: BlockPlanningExport) => void
}
