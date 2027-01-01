/** The analyses the stand map's Layers list holds, and what turning one on or off changes. Pure. */
import {
  ANALYSIS_MODES,
  INITIAL_ANALYSIS,
  type AnalysisMode,
  type WorkflowFeature,
  type WorkflowOptions,
} from '../analysisWorkflows'
import { isHeatmapMode } from '../canopyHeatmaps'
import { isSpeciesMode } from '../species'
import type { StandViewId } from './views'

/** An analysis drawn by its own row. Building models are one selected mesh, so they stay in the Buildings view. */
export const STAND_MODE_GROUPS: readonly { view: StandViewId; name: string; modes: readonly AnalysisMode[] }[] = [
  { view: 'canopy', name: 'Canopy', modes: ['canopy-height', 'canopy-density', 'strata'] },
  { view: 'trees', name: 'Trees', modes: ['trees'] },
  { view: 'forestry', name: 'Forestry', modes: ['gaps', 'plots', 'texture', 'edges', 'clearance'] },
  // One row for the species maps: the one chosen in the Species view, or the leading species.
  { view: 'species', name: 'Species', modes: ['species'] },
]

export interface ModeState {
  /** The open view's analysis, drawn by the view itself. */
  active: AnalysisMode | null
  /** The open view's analysis, switched off in the list. */
  hidden: boolean
  /** Analyses kept on the map whatever view is open. */
  pinned: readonly AnalysisMode[]
}

const sameRow = (a: AnalysisMode, b: AnalysisMode) => a === b || (isSpeciesMode(a) && isSpeciesMode(b))

/** The analysis a row stands for now: the open one, then the one kept on the map, then the row's own. */
export const rowMode = (mode: AnalysisMode, { active, pinned }: ModeState) =>
  (active && sameRow(active, mode) ? active : pinned.find((id) => sameRow(id, mode))) ?? mode

/** The analyses to draw under the open view's. */
export const pinnedUnderActive = ({ active, pinned }: ModeState) => pinned.filter((mode) => mode !== active)

export const isModeShown = (mode: AnalysisMode, state: ModeState, options: WorkflowOptions) =>
  mode === state.active
    ? !state.hidden &&
      !(isHeatmapMode(mode) && options.heatOpacity === 0) &&
      !(isSpeciesMode(mode) && options.speciesOpacity === 0)
    : state.pinned.includes(mode)

/** One analysis a row, in the order the list has them. */
export function setPinned(pinned: readonly AnalysisMode[], mode: AnalysisMode, on: boolean): AnalysisMode[] {
  const others = pinned.filter((id) => !sameRow(id, mode))
  return on ? [...others, mode] : others
}

const settings = new WeakMap<WorkflowOptions, Map<AnalysisMode, WorkflowOptions>>()
/**
 * A kept analysis is drawn with the settings last used for it, and never fully transparent. The same settings give
 * the same object, so working in the open view does not redraw what is kept under it.
 */
export function pinnedOptions(mode: AnalysisMode, options: WorkflowOptions = INITIAL_ANALYSIS): WorkflowOptions {
  const known = settings.get(options) ?? new Map<AnalysisMode, WorkflowOptions>()
  settings.set(options, known)
  const made = known.get(mode) ?? keptOptions(mode, options)
  known.set(mode, made)
  return made
}
function keptOptions(mode: AnalysisMode, options: WorkflowOptions): WorkflowOptions {
  return {
    ...options,
    mode,
    selectedId: null,
    treeOnlySelected: false,
    treeShowPoints: false,
    heatOpacity: options.heatOpacity || INITIAL_ANALYSIS.heatOpacity,
    speciesOpacity: options.speciesOpacity || INITIAL_ANALYSIS.speciesOpacity,
  }
}

/** The layers a view has its own default for. One chosen in the Layers list keeps that choice from view to view. */
export type StandOverlay = 'surface' | 'trees' | 'buildings' | 'reference' | 'tops'
export type StandOverlays = Readonly<Partial<Record<StandOverlay, boolean>>>

export const modeInfo = (mode: AnalysisMode) => ANALYSIS_MODES.find((item) => item.id === mode)!
/** The layer's name. The crowns' own view is named after what else it does (isolating one tree). */
export const modeName = (mode: AnalysisMode) => (mode === 'trees' ? 'Tree crowns' : modeInfo(mode).label)

type Rows = (options: WorkflowOptions) => WorkflowFeature[]
const keptRows = new WeakMap<WorkflowOptions, { rowsFor: Rows; features: WorkflowFeature[] }>()
/** The features of a kept analysis, worked out again only for other settings or other data. */
export function pinnedFeatures(options: WorkflowOptions, rowsFor: Rows) {
  const known = keptRows.get(options)
  if (known?.rowsFor === rowsFor) return known.features
  const features = isHeatmapMode(options.mode) ? [] : rowsFor(options)
  keptRows.set(options, { rowsFor, features })
  return features
}
