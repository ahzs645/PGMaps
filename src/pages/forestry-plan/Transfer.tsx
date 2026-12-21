import { Outlet, useNavigate } from 'react-router-dom'
import { PlanBlockContext } from '@/components/forestry/PlanBlockOffer'
import { useRead } from '@/lib/state/web/hooks'
import { ToolState } from '@/lib/state/web/ToolState'
import { savedPlanAtom, readPlan, recordNote } from './state/web'
import { resolvePick, type PickedBlock, type Check } from './selection'

const changed = 'This block or schedule changed. Choose the current footprint in your plan.'
type Request = { pick: PickedBlock; tool: Check }

function SelectedBlock({ pick, tool }: Request) {
  const navigate = useNavigate()
  const { data, loading, error } = useRead(savedPlanAtom)
  const block = resolvePick(data ?? null, pick)?.active ?? undefined
  return (
    <PlanBlockContext.Provider
      value={{
        block,
        error: error || (!loading && !block ? changed : ''),
        verify: async () => {
          if (!resolvePick(await readPlan(), pick)?.active) throw Error(changed)
        },
        back: (summary) => {
          if (summary) recordNote({ pick, tool, summary, date: new Date().toLocaleString() })
          navigate('/dev/forestry', { state: { pick } })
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
