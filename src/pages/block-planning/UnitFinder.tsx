import { useEffect } from 'react'
import { MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InlineAlert } from '@/components/ui/map-panels'
import { polygonInteriorPoint } from '../dev-forestry/visibility'
import { usePanelRead } from '@/lib/state/web/hooks'
import { setArea } from './edits'
import type { Plan } from './plan'
import { unitAtAtom, type UnitFindState } from './state/baseline'

const IDLE: UnitFindState = { status: 'idle' }
/** Names the order's unit the first block is in, so nobody has to know it. It is set only when it was asked for. */
export function UnitFinder({ plan, edit }: { plan: Plan; edit: (change: (plan: Plan) => Plan) => void }) {
  const { state, start, cancel } = usePanelRead(unitAtAtom, IDLE)
  const block = plan.blocks[0]
  useEffect(() => {
    if (state.status !== 'found') return
    const { district, ndu } = state
    edit((p) => setArea(p, { district, ndu }))
    cancel()
  }, [state, edit, cancel])
  if (!block) return null
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        disabled={state.status === 'asking'}
        onClick={() => {
          const at = polygonInteriorPoint(block.shapes[0].geometry)
          if (at) start([at.lng, at.lat])
        }}
      >
        <MapPin />
        {state.status === 'asking' ? 'Looking it up…' : `Use the unit ${block.name} is in`}
      </Button>
      {state.status === 'none' && (
        <InlineAlert tone="info">{block.name} is outside the Prince George order, so it has no unit.</InlineAlert>
      )}
      {state.status === 'failed' && <InlineAlert tone="error">{state.error}</InlineAlert>}
    </>
  )
}
