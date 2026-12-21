import { useMemo } from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { PlanBlockContext } from '@/components/forestry/PlanBlockOffer'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import { FORESTRY_PLANNERS } from '@/lib/mapApps/forestryWorkspaces'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { loadWorkspace, updateCheck, type Workspace } from '../block-planning/store'
import { workspaceAtom } from './state/web'
import {
  checkIds,
  checkRequest,
  checks,
  currentNotes,
  keepNote,
  resolvePick,
  roadFor,
  routeRevisionFor,
  usesRoad,
  type Check,
  type CheckRequest,
  type Note,
} from './selection'

const changed = 'This project, block or schedule changed. Choose the current footprint in your plan.'

function proposed(data: Workspace | undefined, { projectId, pick, tool, routeRevision }: CheckRequest) {
  if (data?.project.id !== projectId || !data) return
  const active = resolvePick(data.plan, pick)?.active
  if (!active) return
  const block = { ...active, projectId }
  if (!usesRoad(tool)) return block
  const road = roadFor(data.rows, pick)
  return routeRevisionFor(tool, road) === routeRevision ? { ...block, road } : undefined
}

function SelectedBlock(request: CheckRequest) {
  const { pick, tool, projectId } = request
  const navigate = useNavigate()
  const { data, loading, error } = useRead(workspaceAtom)
  const block = proposed(data ?? undefined, request)
  const steps = useMemo(() => {
    if (!data || !resolvePick(data.plan, pick)) return []
    const saved = new Set(currentNotes(data.rows, data.plan, pick).map((n) => n.tool))
    return [
      ...checkIds.map((id) => ({ id, label: checks[id][0] as string, saved: saved.has(id), here: id === tool })),
      { id: 'impact', label: 'Block impact', saved: saved.has('impact'), here: false },
    ]
  }, [data, pick, tool])
  /** Saves the result, and gives the checks as they then stand. */
  async function keep(summary: string, road?: PlanRoad): Promise<Note[]> {
    if (!data || !block) throw Error(changed)
    const note: Note = {
      pick,
      tool,
      summary,
      date: new Date().toLocaleString(),
      ...(tool === 'road-design' && road ? { road } : {}),
      ...(usesRoad(tool) && block.road ? { routeRevision: routeRevisionFor(tool, block.road) } : {}),
    }
    await updateCheck(data.project, note)
    return keepNote(data.rows, note)
  }
  return (
    <PlanBlockContext.Provider
      value={{
        block,
        error: error || (!loading && !block ? changed : ''),
        verify: async () => {
          if (!proposed(await loadWorkspace(), request)) throw Error(changed)
        },
        back: async (summary, road) => {
          if (summary) await keep(summary, road)
          navigate('/dev/forestry', { state: { pick, projectId } })
        },
        steps,
        go: async (step, summary, road) => {
          const rows = summary ? await keep(summary, road) : (data?.rows ?? [])
          if (step === 'impact')
            navigate(FORESTRY_PLANNERS.blocks.href, {
              state: { projectId, pick, forestryStep: 'compare', impact: true },
            })
          else
            navigate('/dev/forestry/' + step, {
              state: { forestryRequest: checkRequest(projectId, rows, pick, step as Check) },
            })
        },
      }}
    >
      <Outlet />
    </PlanBlockContext.Provider>
  )
}

export default function Transfer(props: CheckRequest) {
  return (
    <ToolState>
      <SelectedBlock {...props} />
    </ToolState>
  )
}
