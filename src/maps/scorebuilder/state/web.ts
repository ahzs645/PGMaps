/**
 * The score builder's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**):
 * the starting values each mount's `ToolState` gives its atoms. The labs and the project
 * workspace's score map read the monitors and the food records through their own maps' atoms, the
 * BC EnviroScreen release through `state/reads.ts`, and the labs' control state from the address
 * they were opened on.
 */
import { findProjectPackageBySlug } from '@/lib/projectPackages'
import { monitorBindings } from '@/maps/airquality/state/web'
import { restaurantBindings } from '@/maps/foodmap/state/web'
import { startHistory } from '../lib/controlHistory'
import type { ScoreLabKind } from '../lib/labs'
import { createInitialScoreBuilderState } from '../hooks/scoreBuilderReducer'
import { bcEnviroScreenBindings } from '../hooks/useBcEnviroScreenData'
import { controlHistoryAtom, shareTokenAtom } from './controls'
import { projectLookupAtom, projectSlugAtom, type ProjectLookup } from './reads'

const browserProjectLookup: ProjectLookup = {
  titleOf: async (slug) => (await findProjectPackageBySlug(slug))?.title ?? null,
}

/** What every page reading the score builder's datasets needs, labs or not. */
export function datasetBindings() {
  return [...restaurantBindings, ...monitorBindings, ...bcEnviroScreenBindings()]
}

/**
 * A lab's starting values, read from the address it opens on: the control state (with an empty
 * undo history), the share link's token and the project a deep link names. Called once a mount.
 */
export function labBindings(searchParams: URLSearchParams, lab: ScoreLabKind) {
  return [
    ...datasetBindings(),
    [controlHistoryAtom, startHistory(createInitialScoreBuilderState(searchParams, lab))] as const,
    [shareTokenAtom, searchParams.get('s')] as const,
    [projectSlugAtom, searchParams.get('project')] as const,
    [projectLookupAtom, browserProjectLookup] as const,
  ]
}
