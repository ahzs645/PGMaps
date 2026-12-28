import { createContext, useContext, useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { ArrowLeft, ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { TextButton } from '@/components/ui/text-button'
import { ToolbarPopover } from '@/components/ui/toolbar-popover'
import { cn } from '@/lib/utils'
import type { PlanRoad } from '@/lib/forestry/planRoad'
import { usePlanWorkspace, useWorkspaceTool } from './PlanWorkspace'
import { PlanLinkCard, type PlanDesign } from './PlanLink'

export interface PlanCut {
  name: string
  year: number
  geometry: GeoJSON.Polygon | GeoJSON.MultiPolygon
}

/** The only plan data a receiving tool gets. No history or review answers, and other blocks only where they count. */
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
  /** The plan's other cuts in this schedule, for Watershed ECA alone: a basin's limit is on all of them together. */
  others?: PlanCut[]
  /** Every cut of every schedule, for Watershed ECA alone, where the plan has more than one to compare. */
  schedules?: { id: string; name: string; cuts: PlanCut[] }[]
  /** The mapped road nearest the block, for Road design alone, when no tenure record would lead there. */
  nearestRoad?: { name: string; line: [number, number][] }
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
  /** Opened by a press that asked for this work, so it begins without another. */
  start?: boolean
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
/** The plan block this visit is for, once it has been read. */
export const usePlanBlock = () => useContext(PlanBlockContext)?.block

interface Props {
  action: string
  detail?: string
  acceptedDetail?: string
  beforeReturn?: () => Promise<void>
  onUse: (block: PlanBlock) => void | Promise<void>
  /** Work already started on this block in this tool, offered before starting again. */
  resume?: { action: string; run: () => void | Promise<void> }
  /** Bring the block in as the tool opens, in the combined workspace or when the press before asked for it. Only where that replaces no one's work. */
  automatic?: boolean
  applied?: (block: PlanBlock) => boolean
  road?: (block: PlanBlock) => PlanRoad | undefined
  /** The full record the plan keeps, its parts set apart by " · ". */
  result?: (block: PlanBlock) => string | null
  /** The finding alone, for the bar. Left out, it is the record's first part. */
  headline?: () => string | undefined
  /** What a visit that did not start from the plan can add to it. */
  design?: () => PlanDesign | null
  /** False while the design is being edited or worked out: the offer stays, and cannot be taken. */
  designSettled?: boolean
}

/** A record's parts, one for each line: set apart by dots, or else sentences of their own. */
const partsOf = (record: string) =>
  record.split(record.includes(' · ') ? ' · ' : /(?<=\.)\s+(?=[\dA-Z])/).map((part) => part.replace(/\.$/, ''))

export function PlanBlockOffer({
  action,
  detail,
  acceptedDetail,
  onUse,
  resume,
  automatic = false,
  result,
  headline,
  applied,
  beforeReturn,
  road,
  design,
  designSettled,
}: Props) {
  const offer = useContext(PlanBlockContext)
  const aboutId = useId()
  const [busy, setBusy] = useState(false)
  const [used, setUsed] = useState(false)
  const [failure, setFailure] = useState('')
  const workspace = usePlanWorkspace()
  const { block, verify, back, keep, kept, start, error = '', steps = [], go } = offer ?? {}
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
    (workspace || start) &&
    block &&
    !used &&
    !busy &&
    !failure &&
    (resume || (automatic && (start || workspace?.autoOpen()))),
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
  if (!offer) return <PlanLinkCard design={design} settled={designSettled} />
  const parts = summary ? partsOf(summary) : []
  const said =
    (summary && (headline?.() ?? parts[0])) ||
    acceptedDetail ||
    'Block copied. Changes here stay separate from the plan.'
  const about = parts.length
    ? parts.map((part, i) => (
        <span key={i} className="block first-letter:uppercase">
          {part}
        </span>
      ))
    : accepted
      ? said
      : detail
  return (
    <section
      aria-label="Block from your plan"
      data-plan-bar=""
      className="mx-2 flex min-w-0 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border bg-card px-2 py-1 text-xs text-card-foreground [overflow-wrap:anywhere]"
    >
      {!workspace && (
        <Button
          size="xs"
          touchSize="sm"
          variant="ghost"
          className="shrink-0 gap-1 px-1.5"
          disabled={busy}
          onClick={() => void apply('back')}
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          <span>
            Back<span className="max-md:sr-only"> to plan</span>
          </span>
        </Button>
      )}
      {block ? (
        <>
          {/* The workspace bar already names the block, its schedule and its year. */}
          {!workspace && (
            <p className="min-w-0 max-md:flex-1">
              <span className="font-semibold">{block.name}</span>{' '}
              <span className="text-muted-foreground">
                <span className="max-md:hidden">
                  · {block.hectares.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha{' '}
                </span>
                · {block.schedule} · {block.year}
              </span>
            </p>
          )}
          {accepted && (
            <p
              role="status"
              className={cn(
                'min-w-0',
                // A finding is short and keeps to one line. What to do next may take two.
                summary ? 'line-clamp-1 font-semibold tabular-nums' : 'line-clamp-2 grow basis-52',
                !workspace && 'max-md:order-3 max-md:basis-full',
              )}
            >
              {said}
            </p>
          )}
        </>
      ) : (
        !error && <p role="status">Opening your block…</p>
      )}
      {block && (about || !workspace) && (
        <div className={cn('flex shrink-0', !workspace && 'max-md:order-2 max-md:ml-auto')}>
          <InfoTip label="About this block">
            {!workspace && (
              <span className="block font-medium">
                {block.shape} · {block.hectares.toLocaleString(undefined, { maximumFractionDigits: 2 })} ha gross
              </span>
            )}
            {about}
          </InfoTip>
        </div>
      )}
      <div
        className={cn(
          'flex flex-wrap items-center gap-1 empty:hidden md:ml-auto',
          !workspace && 'max-md:order-4 max-md:basis-full max-md:justify-end',
        )}
      >
        {block && !accepted && (
          <>
            {resume && (
              <Button size="xs" touchSize="sm" disabled={busy} onClick={() => void apply('resume')}>
                {resume.action}
              </Button>
            )}
            <Button
              size="xs"
              touchSize="sm"
              variant={resume ? 'outline' : 'default'}
              disabled={busy}
              aria-describedby={detail ? aboutId : undefined}
              onClick={() => void apply('use')}
            >
              {action}
            </Button>
            {detail && (
              <span id={aboutId} hidden>
                {detail}
              </span>
            )}
          </>
        )}
        {workspace && summary && summary !== kept && (
          <Button size="xs" touchSize="sm" disabled={busy} onClick={() => void apply('keep')}>
            {kept ? 'Keep new result' : 'Keep result'}
          </Button>
        )}
        {workspace && summary && summary === kept && (
          <p role="status" className="text-muted-foreground">
            Kept with this block.
          </p>
        )}
        {!workspace && summary && next && go && (
          <Button size="xs" touchSize="sm" disabled={busy} onClick={() => void apply('go', next.id)}>
            Keep &amp; go to {next.label}
          </Button>
        )}
        {!workspace && summary && (
          <Button
            size="xs"
            touchSize="sm"
            variant={next && go ? 'outline' : 'default'}
            disabled={busy}
            onClick={() => void apply('keep')}
          >
            Keep &amp; return
          </Button>
        )}
      </div>
      <div className={cn('flex shrink-0 items-center gap-1 empty:hidden', !workspace && 'max-md:order-2')}>
        {!workspace && block && go && others.length > 0 && (
          <ToolbarPopover
            label="Other checks"
            icon={<ListChecks aria-hidden="true" />}
            caption={
              <span>
                <span className="max-md:sr-only">Checks </span>
                {others.filter((s) => s.saved).length}/{others.length}
              </span>
            }
            variant="ghost"
            touchSize="sm"
            align="end"
          >
            <div className="p-2.5 text-xs">
              <p className="font-medium">Other checks</p>
              <ul className="mt-1.5 space-y-1.5">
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
              {summary && <p className="mt-1.5 text-muted-foreground">Your result is kept when you move on.</p>}
            </div>
          </ToolbarPopover>
        )}
      </div>
      {(failure || error) && (
        <p role="alert" className="order-last basis-full text-destructive">
          {failure || error}
        </p>
      )}
    </section>
  )
}
