import { useEffect, useState } from 'react'
import { useAtomValue } from '@effect/atom-react'
import { RotateCw } from 'lucide-react'
import { useOnline } from '@/lib/offline/useOnline'
import { usePanelRead } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/ui/info-tip'
import { shapeSignature } from '../block-planning/records'
import type { Plan } from '../block-planning/plan'
import { factsFor, neverRead, PARTS, type BlockFacts } from './auto/facts'
import { lookupAtom, type Lookup } from './auto/state/web'
import { selection } from './selection'
import { automaticAtom } from './state/web'

const idle: Lookup = { status: 'idle' }

/** Reads the public records for the working block as it opens, and for the rest of the plan when asked. */
export function Lookups({
  projectId,
  plan,
  blockId,
  scheduleId,
  facts,
  asked,
}: {
  projectId: string
  plan: Plan
  blockId: string
  scheduleId: string
  facts: BlockFacts[]
  /** A footprint to check whatever the setting says, because a press asked for it. */
  asked?: string
}) {
  const { state, start, cancel } = usePanelRead(lookupAtom, idle)
  const automatic = useAtomValue(automaticAtom)
  const [stopped, setStopped] = useState(false)
  const blocks = plan.blocks.flatMap((b) => {
    const chosen = selection(plan, b.id, scheduleId)!
    if (!(chosen.hectares > 0)) return []
    const { geometry, id: shapeId } = chosen.shape
    return [{ blockId: b.id, name: b.name, scheduleId, shapeId, footprint: shapeSignature(geometry), geometry }]
  })
  const own = blocks.find((b) => b.blockId === blockId)
  const read = own && factsFor(facts, blockId, own.footprint)
  const missingOf = (b: (typeof blocks)[number]) => {
    const held = factsFor(facts, b.blockId, b.footprint)
    return !held ? [b] : neverRead(held).length ? [{ ...b, held }] : []
  }
  const waiting = blocks.flatMap(missingOf)
  const lacking = own ? missingOf(own) : []
  const reading = state.status === 'reading'
  const wanted = automatic || (asked !== undefined && own?.footprint === asked)
  const online = useOnline()
  // A read that failed is tried once more when the connection has been away, not over and over.
  const [wasAway, setWasAway] = useState(false)
  if (!online && !wasAway) setWasAway(true)
  const failed = state.status === 'done' && !!state.failed
  const due = lacking.length > 0 && wanted && !stopped && !reading && online && (!failed || wasAway)
  useEffect(() => {
    if (!due) return
    setWasAway(false)
    start({ projectId, blocks: lacking })
    // `own` is rebuilt on every render. `due` changes only with the block, its footprint or the switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, own?.blockId, own?.footprint])
  if (!own) return null
  const sent = (
    <InfoTip label="About these checks">
      Sends the block’s outline to the BC Data Catalogue’s map services, never its name. To check only when you ask,
      turn off “Check blocks automatically” in My defaults.
    </InfoTip>
  )
  return (
    <section aria-label="Public records for this block" className="space-y-2 text-sm">
      {state.status === 'reading' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="min-w-0">
            Checking {state.name} against public records
            {state.total > 1 && `, ${state.done + 1} of ${state.total}`}
            {state.part ? ': ' + PARTS[state.part].toLowerCase() : ''}…{' '}
            <span className="text-muted-foreground">About a minute a block.</span>
            {sent}
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setStopped(true)
              cancel()
            }}
          >
            Stop
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0">
            {read
              ? `Records read ${read.readOn}`
              : online
                ? 'Records not read yet'
                : 'No connection, so records are not read yet'}
            {sent}
          </p>
          {read ? (
            <Button
              size="icon-xs"
              variant="outline"
              className="rounded-full"
              aria-label="Check again"
              title="Check again"
              onClick={() => start({ projectId, blocks: [own] })}
            >
              <RotateCw aria-hidden="true" />
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => start({ projectId, blocks: [own] })}>
              Check {own.name}
            </Button>
          )}
          {waiting.some((b) => b.blockId !== blockId) && (
            <Button size="sm" variant="outline" onClick={() => start({ projectId, blocks: waiting })}>
              {waiting.length === 1
                ? 'Check ' + waiting[0].name + ' too'
                : `Check the ${waiting.length} blocks not checked yet`}
            </Button>
          )}
        </div>
      )}
      {state.status === 'done' && state.failed && (
        <p role="alert" className="text-destructive">
          Could not check the block. {state.failed}
        </p>
      )}
      {!reading && read && read.missing.length > 0 && (
        <div className="text-warning" role="status">
          <p>Not read, so not answered:</p>
          <ul className="list-inside list-disc">
            {read.missing.map(({ part, why }, i) => (
              <li key={i}>
                {PARTS[part]}. {why}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
