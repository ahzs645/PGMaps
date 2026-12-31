import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import type { Workspace } from '../../block-planning/store'
import { checkRequest, workingSelection, type Check } from '../selection'

export interface WorkspaceTab {
  id: string
  label: string
  title: string
  href: string
  /** Opens with the working block, and keeps a result for it. */
  check?: Check
}

const tool = (check: Check, label: string, title: string): WorkspaceTab => ({
  id: check,
  label,
  title,
  href: '/dev/forestry/' + check,
  check,
})
const planner = FORESTRY_PLANNERS.blocks.href

/** In the order a block is usually worked. Blocks and Legal are two places in the same planner. */
export const WORKSPACE_TABS: readonly WorkspaceTab[] = [
  { id: 'plan', label: 'Plan', title: 'The project, its answers and every check', href: '/dev/forestry' },
  { id: 'blocks', label: 'Blocks', title: 'Draw blocks, set years and compare patches', href: planner },
  tool('road-design', 'Roads', 'Design the road to this block'),
  tool('standards-unit-builder', 'Net area', 'Split the block into road access and productive ground'),
  tool('timber-volume', 'Timber', 'Estimate the standing volume'),
  tool('thlb-impact', 'THLB', 'Measure the harvestable part from a land base file'),
  tool('eca', 'Watershed', 'Check clearing in the watershed at harvest'),
  tool('fuel-types', 'Fuels', 'List the fire behaviour fuel types'),
  tool('visual-quality', 'Views', 'Check what a road or viewpoint would see'),
  { id: 'legal', label: 'Legal', title: 'Review the rules for this block', href: planner },
]

const trimmed = (path: string) => path.replace(/\/+$/, '')
export const atHref = (tab: WorkspaceTab, pathname: string) => trimmed(pathname) === tab.href

/** The tab a page belongs to. `reported` settles it where one page covers two. */
export function tabAt(pathname: string, reported: string | null): WorkspaceTab | undefined {
  // Reshaping is part of the block work, in an editor of its own.
  const path = trimmed(pathname) === '/dev/forestry/cutblock-editor' ? planner : trimmed(pathname)
  const here = WORKSPACE_TABS.filter((tab) => tab.href === path)
  return here.find((tab) => tab.id === reported) ?? here[0]
}

/** What a tab needs to open on the working block: the same request the Forestry page sends. */
export function tabState(tab: WorkspaceTab, { project, plan, rows }: Pick<Workspace, 'project' | 'plan' | 'rows'>) {
  const chosen = workingSelection(plan, project.pick)
  if (tab.check)
    return chosen?.active ? { forestryRequest: checkRequest(project.id, rows, chosen.pick, tab.check) } : null
  const pick = { projectId: project.id, ...(chosen ? { pick: chosen.pick } : {}) }
  return tab.id === 'plan' ? pick : { ...pick, forestryStep: tab.id === 'legal' ? 'review' : 'blocks' }
}
