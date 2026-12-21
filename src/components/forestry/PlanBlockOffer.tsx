import { createContext, useContext, useState } from 'react'
import { Button } from '@/components/ui/button'

/** The only plan data a receiving tool gets. No history, other blocks or review answers. */
export interface PlanBlock {
  blockId: string
  scheduleId: string
  shapeId: string
  name: string
  schedule: string
  shape: string
  year: number
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
  hectares: number
}

interface Offer {
  block?: PlanBlock
  error: string
  verify: () => Promise<void>
  back: (result?: string) => void
}

// The site provides the reader. Standalone tools have no dependency on the planner or its database.
export const PlanBlockContext = createContext<Offer | null>(null)
export const usePlanBlockRequested = () => useContext(PlanBlockContext) !== null

interface Props {
  action: string
  detail?: string
  beforeReturn?: () => Promise<void>
  onUse: (block: PlanBlock) => void | Promise<void>
  applied?: (block: PlanBlock) => boolean
  result?: (block: PlanBlock) => string | null
}

export function PlanBlockOffer({ action, detail, onUse, result, applied, beforeReturn }: Props) {
  const offer = useContext(PlanBlockContext)
  const [busy, setBusy] = useState(false)
  const [used, setUsed] = useState(false)
  const [failure, setFailure] = useState('')
  if (!offer) return null
  const { block, verify, back, error } = offer
  const accepted = block && used && (!applied || applied(block))
  const summary = accepted && result?.(block)
  async function apply(intent: 'use' | 'back' | 'keep') {
    if (busy) return
    setBusy(true)
    setFailure('')
    try {
      if (intent !== 'back') await verify()
      if (intent !== 'use') {
        await beforeReturn?.()
        back(intent === 'keep' && summary ? summary : undefined)
      } else if (block) {
        await onUse(block)
        setUsed(true)
      }
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not use this block. Return to the plan and try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section
      aria-label="Block from your plan"
      className="m-2 min-w-0 space-y-2 rounded-lg border border-primary/30 bg-card p-3 text-xs text-card-foreground [overflow-wrap:anywhere]"
    >
      {block ? (
        <>
          <p className="font-semibold">
            {block.name} · {block.hectares.toLocaleString(undefined, { maximumFractionDigits: 2 })} ha gross
          </p>
          <p>
            {block.schedule} · {block.year} · {block.shape}
          </p>
          {!accepted && detail && <p className="text-muted-foreground">{detail}</p>}
          {accepted && <p role="status">{summary || 'Block copied. Changes here stay separate from the plan.'}</p>}
        </>
      ) : (
        !error && <p role="status">Opening your block…</p>
      )}
      {(failure || error) && (
        <p role="alert" className="text-destructive">
          {failure || error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {block && !accepted && (
          <Button size="sm" disabled={busy} onClick={() => void apply('use')}>
            {action}
          </Button>
        )}
        {summary && (
          <Button size="sm" disabled={busy} onClick={() => void apply('keep')}>
            Keep result &amp; return
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void apply('back')}>
          Back to plan
        </Button>
      </div>
    </section>
  )
}
