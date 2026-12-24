import { createContext, useContext, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Notification } from '@/components/ui/notification'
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

/**
 * Offers the plan to a tool opened on its own: the block it is working on, or a place for what was
 * drawn here. An offer rather than a control, so it floats in the notification stack until used or
 * closed.
 */
export function PlanLinkCard({ design, settled = true }: { design?: () => PlanDesign | null; settled?: boolean }) {
  const link = useContext(PlanLinkContext)
  const [dismissed, setDismissed] = useState(false)
  const [failure, setFailure] = useState('')
  const invite = link?.invite
  const ready = design?.() ?? null
  if (!link || dismissed || (!invite && !ready)) return null
  const send = (design: PlanDesign) => {
    try {
      link.send(design)
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not send this to the plan.')
    }
  }
  const accept = invite && (
    <Button size="xs" touchSize="sm" variant="outline" className="shrink-0" onClick={link.accept}>
      Work on this block
    </Button>
  )
  const add = ready && (
    <Button size="xs" touchSize="sm" className="shrink-0" disabled={!settled} onClick={() => send(ready)}>
      {ready.road ? 'Add road to plan' : 'Add blocks to plan'}
    </Button>
  )
  return (
    <Notification
      id="plan-link"
      aria-label="Forestry plan"
      icon={null}
      title={invite && `Your plan · ${invite.name}`}
      message={
        <>
          {invite &&
            `${invite.hectares.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha · ${invite.schedule}, ${invite.year}`}
          {invite && ready && <br />}
          {ready && nameOf(ready)}
        </>
      }
      // One offer keeps to a line, so it covers little of what is under it.
      action={accept && add ? undefined : accept || add}
      actions={
        accept &&
        add && (
          <>
            {accept}
            {add}
          </>
        )
      }
      onDismiss={() => setDismissed(true)}
      dismissLabel="Hide the plan offer"
    >
      {failure && (
        <p role="alert" className="mt-1 text-xs text-destructive">
          {failure}
        </p>
      )}
    </Notification>
  )
}

function nameOf({ road, blocks }: PlanDesign): string {
  const count = `${blocks.length} proposed ${blocks.length === 1 ? 'block' : 'blocks'}`
  if (!road) return count
  return blocks.length ? `${road.name}, with ${count}` : road.name
}
