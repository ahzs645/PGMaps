import { loadWorkspace } from '../block-planning/store'
import { checkRequest, workingSelection, type Check, type CheckRequest } from './selection'
import type { PlanInvite } from '@/components/forestry/PlanLink'

/** The working block of the project open in this browser, for a tool opened on its own. */
export async function findInvite(tool: Check): Promise<{ invite: PlanInvite; request: CheckRequest } | null> {
  const { project, plan, rows, unreadable } = await loadWorkspace()
  if (unreadable) return null
  const chosen = workingSelection(plan, project.pick)
  if (!chosen?.active) return null
  const { name, hectares, schedule, year } = chosen.active
  return { invite: { name, hectares, schedule, year }, request: checkRequest(project.id, rows, chosen.pick, tool) }
}
