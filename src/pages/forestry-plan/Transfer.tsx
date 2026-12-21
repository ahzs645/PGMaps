import { Outlet, useNavigate } from 'react-router-dom'
import { PlanBlockContext } from '@/components/forestry/PlanBlockOffer'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { loadWorkspace, updateCheck, type Workspace } from '../block-planning/store'
import { workspaceAtom } from './state/web'
import { resolvePick, roadFor, roadRevision, type PickedBlock, type Check } from './selection'

const changed = 'This project, block or schedule changed. Choose the current footprint in your plan.'
type Request = { projectId: string; pick: PickedBlock; tool: Check; routeRevision?: string }

function proposed(data: Workspace | undefined, { projectId, pick, tool, routeRevision }: Request) {
  if (data?.project.id !== projectId || !data) return
  const block = resolvePick(data.plan, pick)?.active
  if (!block) return
  if (tool !== 'visual-quality') return block
  const road = roadFor(data.rows, pick)
  return roadRevision(road) === routeRevision ? { ...block, road } : undefined
}

function SelectedBlock(request: Request) {
  const { pick, tool, projectId } = request
  const navigate = useNavigate()
  const { data, loading, error } = useRead(workspaceAtom)
  const block = proposed(data ?? undefined, request)
  return (
    <PlanBlockContext.Provider
      value={{
        block,
        error: error || (!loading && !block ? changed : ''),
        verify: async () => {
          if (!proposed(await loadWorkspace(), request)) throw Error(changed)
        },
        back: async (summary, road) => {
          if (summary) {
            if (!data || !block) throw Error(changed)
            await updateCheck(data.project, {
              pick,
              tool,
              summary,
              date: new Date().toLocaleString(),
              ...(tool === 'road-design' && road ? { road } : {}),
              ...(tool === 'visual-quality' && block.road ? { routeRevision: roadRevision(block.road) } : {}),
            })
          }
          navigate('/dev/forestry', { state: { pick, projectId } })
        },
      }}
    >
      <Outlet />
    </PlanBlockContext.Provider>
  )
}

export default function Transfer(props: Request) {
  return (
    <ToolState>
      <SelectedBlock {...props} />
    </ToolState>
  )
}
