import { createContext, useContext, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { PlanRoad } from '@/lib/forestry/planRoad'

/** Work started in a tool that can join the plan: a road, the blocks proposed beside it, or both. */
export interface PlanDesign {
  /** Where it came from, kept as each added block's source. */
  source: string
  road?: PlanRoad
  blocks: { name: string; geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon }[]
}

/** The block the saved plan is working on, as an invitation. Nothing is copied until the person asks. */
export interface PlanInvite {
  name: string
  hectares: number
  schedule: string
  year: number
}

export interface PlanLink {
  invite?: PlanInvite
  /** Reopen this tool with the invited block. */
  accept: () => void
  send: (design: PlanDesign) => void
}

/** The site provides this on an ordinary visit. Standalone and offline copies have none, so nothing shows. */
export const PlanLinkContext = createContext<PlanLink | null>(null)

/** Shown where a tool would show a block sent from the plan, when it was opened on its own. */
export function PlanLinkCard({ design }: { design?: () => PlanDesign | null }) {
  const link = useContext(PlanLinkContext)
  const [dismissed, setDismissed] = useState(false)
  const [failure, setFailure] = useState('')
  const invite = link?.invite
  const ready = design?.() ?? null
  if (!link || dismissed || (!invite && !ready)) return null
  return (
    <section
      aria-label="Forestry plan"
      data-plan-bar=""
      className="m-2 flex min-w-0 flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-xs text-card-foreground [overflow-wrap:anywhere]"
    >
      {invite && (
        <p className="min-w-0 grow basis-40">
          Your plan · <span className="font-medium">{invite.name}</span> ·{' '}
          {invite.hectares.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha · {invite.schedule},{' '}
          {invite.year}
        </p>
      )}
      {ready && (
        <p className="min-w-0 grow basis-40 text-muted-foreground">
          {ready.road ? `${ready.road.name} can join your forestry plan` : 'These blocks can join your forestry plan'}
          {ready.road && ready.blocks.length > 0 && `, with ${ready.blocks.length} proposed`}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1">
        {invite && (
          <Button size="xs" variant="outline" onClick={link.accept}>
            Work on this block
          </Button>
        )}
        {ready && (
          <Button
            size="xs"
            onClick={() => {
              try {
                link.send(ready)
              } catch (e) {
                setFailure(e instanceof Error ? e.message : 'Could not send this to the plan.')
              }
            }}
          >
            {ready.road ? 'Add road to plan' : 'Add blocks to plan'}
          </Button>
        )}
        <Button size="icon-sm" variant="ghost" aria-label="Hide the plan card" onClick={() => setDismissed(true)}>
          <X />
        </Button>
      </div>
      {failure && (
        <p role="alert" className="basis-full text-destructive">
          {failure}
        </p>
      )}
    </section>
  )
}
