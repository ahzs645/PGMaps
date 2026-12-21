import { useEffect, useState } from 'react'
import { usePanelRead } from '@/lib/state/web/hooks'
import { Button } from '@/components/ui/button'
import { CheckboxField } from '@/components/ui/form-field'
import { shapeSignature } from '../block-planning/records'
import type { Plan } from '../block-planning/plan'
import { factsFor, PARTS, type BlockFacts } from './auto/facts'
import { lookupAtom, type Lookup } from './auto/state/web'
import { selection } from './selection'

const SETTING = 'pgmaps-forestry-lookups'
const wanted = () => {
  try {
    return globalThis.localStorage?.getItem(SETTING) !== 'off'
  } catch {
    return true
  }
}
const idle: Lookup = { status: 'idle' }

/** Reads the public records for the working block as it opens, and for the rest of the plan when asked. */
export function Lookups({
  projectId,
  plan,
  blockId,
  scheduleId,
  facts,
}: {
  projectId: string
  plan: Plan
  blockId: string
  scheduleId: string
  facts: BlockFacts[]
}) {
  const { state, start, cancel } = usePanelRead(lookupAtom, idle)
  const [automatic, setAutomatic] = useState(wanted)
  const [stopped, setStopped] = useState(false)
  const blocks = plan.blocks.flatMap((b) => {
    const chosen = selection(plan, b.id, scheduleId)!
    if (!(chosen.hectares > 0)) return []
    const { geometry, id: shapeId } = chosen.shape
    return [{ blockId: b.id, name: b.name, scheduleId, shapeId, footprint: shapeSignature(geometry), geometry }]
  })
  const own = blocks.find((b) => b.blockId === blockId)
  const read = own && factsFor(facts, blockId, own.footprint)
  const waiting = blocks.filter((b) => !factsFor(facts, b.blockId, b.footprint))
  const reading = state.status === 'reading'
  const due = Boolean(own && !read) && automatic && !stopped && !reading && !(state.status === 'done' && state.failed)
  useEffect(() => {
    if (due && own) start({ projectId, blocks: [own] })
    // `own` is rebuilt on every render. `due` changes only with the block, its footprint or the switch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, own?.blockId, own?.footprint])
  if (!own) return null
  return (
    <section aria-label="Public records for this block" className="mt-5 space-y-2 border-t pt-4 text-sm">
      {state.status === 'reading' ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="min-w-0 grow">
            Checking {state.name} against public records
            {state.total > 1 && `, ${state.done + 1} of ${state.total}`}
            {state.part ? ': ' + PARTS[state.part].toLowerCase() : ''}…{' '}
            <span className="text-muted-foreground">About 20 seconds a block.</span>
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
          <p className="min-w-0 grow">
            {read
              ? `${own.name} was checked against public records on ${read.readOn}.`
              : `${own.name} has not been checked against public records.`}
          </p>
          <Button size="sm" variant="outline" onClick={() => start({ projectId, blocks: [own] })}>
            {read ? 'Check again' : 'Check ' + own.name}
          </Button>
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
      <CheckboxField
        label="Check blocks automatically"
        description="Sends the block’s outline to the BC Data Catalogue’s map services, never its name."
        checked={automatic}
        onCheckedChange={(on) => {
          setAutomatic(on)
          if (on) setStopped(false)
          try {
            localStorage.setItem(SETTING, on ? 'on' : 'off')
          } catch {
            // The choice then lasts for this visit.
          }
        }}
      />
    </section>
  )
}
