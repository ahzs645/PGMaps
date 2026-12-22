import { createContext, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import { usePlanWorkspace, useWorkspaceTool } from './PlanWorkspace'
import { PlanLinkCard, type PlanDesign } from './PlanLink'

/** The only plan data a receiving tool gets. No history, other blocks or review answers. */
export interface PlanBlock {
  /** The browser's id for the project it came from. */
  projectId?: string
  blockId: string
  scheduleId: string
  shapeId: string
  name: string
  schedule: string
  shape: string
  year: number
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
  hectares: number
  road?: PlanRoad
  /** The provincial viewpoint that sees most of the block, when the project has looked it up. */
  viewpoint?: { name: string; lng: number; lat: number }
}

interface Offer {
  block?: PlanBlock
  error: string
  verify: () => Promise<void>
  back: (result?: string, road?: PlanRoad) => Promise<void> | void
  /** Save the result and stay in the tool. */
  keep?: (result: string, road?: PlanRoad) => Promise<void>
  /** The result already kept from this tool. */
  kept?: string
  /** Every check of this block, so one tool can lead to the next without a trip to the hub. */
  steps?: PlanStep[]
  go?: (step: string, result?: string, road?: PlanRoad) => Promise<void> | void
}

export interface PlanStep {
  id: string
  label: string
  /** A result is saved for this block and schedule. */
  saved: boolean
  /** The tool this card is in. */
  here: boolean
}

// The site provides the reader. Standalone tools have no dependency on the planner or its database.
export const PlanBlockContext = createContext<Offer | null>(null)
export const usePlanBlockRequested = () => useContext(PlanBlockContext) !== null

interface Props {
  action: string
  detail?: string
  acceptedDetail?: string
  beforeReturn?: () => Promise<void>
  onUse: (block: PlanBlock) => void | Promise<void>
  /** Work already started on this block in this tool, offered before starting again. */
  resume?: { action: string; run: () => void | Promise<void> }
  /** In the combined workspace, bring the block in as the tool opens. Only where that replaces no one's work. */
  automatic?: boolean
  applied?: (block: PlanBlock) => boolean
  road?: (block: PlanBlock) => PlanRoad | undefined
  result?: (block: PlanBlock) => string | null
  /** What a visit that did not start from the plan can add to it. */
  design?: () => PlanDesign | null
}

export function PlanBlockOffer({
  action,
  detail,
  acceptedDetail,
  onUse,
  resume,
  automatic = false,
  result,
  applied,
  beforeReturn,
  road,
  design,
}: Props) {
  const offer = useContext(PlanBlockContext)
  const [busy, setBusy] = useState(false)
  const [used, setUsed] = useState(false)
  const [failure, setFailure] = useState('')
  const workspace = usePlanWorkspace()
  const { block, verify, back, keep, kept, error = '', steps = [], go } = offer ?? {}
  const accepted = block && used && (!applied || applied(block))
  const summary = accepted && result?.(block)
  const others = steps.filter((s) => !s.here)
  // The next unsaved check after this one, then round to the start of the list.
  const at = steps.findIndex((s) => s.here)
  const next = [...steps.slice(at + 1), ...steps.slice(0, Math.max(0, at))].find((s) => !s.saved)
  const started = Boolean(block && accepted)
  // The block is coming in because the tool opened, not because anyone asked.
  const opened = useRef(false)
  const [opening, setOpening] = useState(false)
  useWorkspaceTool({
    leave: async () => {
      // Nothing has been done here yet, and the tool stops its own reads as it closes.
      if (opening) return
      if (busy) throw Error('Wait for the block to finish opening.')
      await beforeReturn?.()
      if (!started || !block || !summary || summary === kept) return
      // A result kept earlier may rest on choices made with care. Only a press replaces it.
      if (kept) return 'The result you kept earlier stands. Go back and press Keep new result to replace it.'
      await verify?.()
      await keep?.(summary, road?.(block))
    },
  })
  async function apply(intent: 'use' | 'resume' | 'back' | 'keep' | 'go', step?: string) {
    if (busy || !verify || !back) return
    setBusy(true)
    setFailure('')
    try {
      if (intent !== 'back') await verify()
      if (intent === 'resume') {
        await resume?.run()
        setUsed(true)
      } else if (intent === 'keep' && workspace && block && summary) {
        await beforeReturn?.()
        await keep?.(summary, road?.(block))
      } else if (intent !== 'use') {
        // Moving on to another check keeps a finished result, like returning with it.
        const kept = intent !== 'back' && summary ? summary : undefined
        const route = block && kept ? road?.(block) : undefined
        await beforeReturn?.()
        if (step) await go?.(step, kept, route)
        else await back(kept, route)
      } else if (block) {
        await onUse(block)
        setUsed(true)
      }
    } catch (e) {
      setFailure(e instanceof Error ? e.message : 'Could not use this block. Return to the plan and try again.')
    } finally {
      setBusy(false)
      setOpening(false)
    }
  }
  // Reopening saved work reads nothing new. Bringing a block in may, so that follows the person's setting.
  const opensItself = Boolean(
    workspace && block && !used && !busy && !failure && (resume || (automatic && workspace.autoOpen())),
  )
  const openItself = useEffectEvent(() => {
    if (opened.current) return
    opened.current = true
    setOpening(true)
    void apply(resume ? 'resume' : 'use')
  })
  useEffect(() => {
    if (opensItself) openItself()
  }, [opensItself])
  if (!offer) return <PlanLinkCard design={design} />
  return (
    <section
      aria-label="Block from your plan"
      className={cn(
        'm-2 min-w-0 rounded-lg border border-primary/30 bg-card text-xs text-card-foreground [overflow-wrap:anywhere]',
        workspace ? 'flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2' : 'space-y-2 p-3',
      )}
    >
      {block ? (
        <>
          {/* The workspace bar already names the block, its schedule and its year. */}
          {!workspace && (
            <>
              <p className="font-semibold">
                {block.name} · {block.hectares.toLocaleString(undefined, { maximumFractionDigits: 2 })} ha gross
              </p>
              <p>
                {block.schedule} · {block.year} · {block.shape}
              </p>
            </>
          )}
          {!accepted && detail && <p className="text-muted-foreground">{detail}</p>}
          {accepted && (
            <p
              role="status"
              className={cn(workspace && 'line-clamp-2 min-w-0 grow basis-60')}
              title={summary || undefined}
            >
              {summary || acceptedDetail || 'Block copied. Changes here stay separate from the plan.'}
            </p>
          )}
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
          <>
            {resume && (
              <Button size="sm" disabled={busy} onClick={() => void apply('resume')}>
                {resume.action}
              </Button>
            )}
            <Button
              size="sm"
              variant={resume ? 'outline' : 'default'}
              disabled={busy}
              onClick={() => void apply('use')}
            >
              {action}
            </Button>
          </>
        )}
        {workspace && summary && summary !== kept && (
          <Button size="sm" disabled={busy} onClick={() => void apply('keep')}>
            {kept ? 'Keep new result' : 'Keep result'}
          </Button>
        )}
        {workspace && summary && summary === kept && (
          <p role="status" className="text-muted-foreground">
            Kept with this block.
          </p>
        )}
        {!workspace && summary && next && go && (
          <Button size="sm" disabled={busy} onClick={() => void apply('go', next.id)}>
            Keep &amp; go to {next.label}
          </Button>
        )}
        {!workspace && summary && (
          <Button
            size="sm"
            variant={next && go ? 'outline' : 'default'}
            disabled={busy}
            onClick={() => void apply('keep')}
          >
            Keep result &amp; return
          </Button>
        )}
        {!workspace && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void apply('back')}>
            Back to plan
          </Button>
        )}
      </div>
      {!workspace && block && go && others.length > 0 && (
        <details>
          <summary className="cursor-pointer text-muted-foreground">
            Other checks · {others.filter((s) => s.saved).length} of {others.length} saved
          </summary>
          <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1.5">
            {others.map((s) => (
              <li key={s.id}>
                <TextButton disabled={busy} onClick={() => void apply('go', s.id)}>
                  {s.label}
                  {s.saved && ' ✓'}
                  {s.saved && <span className="sr-only"> (saved)</span>}
                </TextButton>
              </li>
            ))}
          </ul>
          {summary && <p className="mt-1 text-muted-foreground">The result above is kept when you move on.</p>}
        </details>
      )}
    </section>
  )
}
