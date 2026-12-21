import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/form-field'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { importBlocks } from './imports'
import { addShape, setEntry } from './edits'
import { parseShape, requestedEntry, shapeOf, standWindow, type Plan } from './plan'

export function parseCandidate(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('name' in value) ||
    !('source' in value) ||
    !('geometry' in value) ||
    typeof value.name !== 'string' ||
    typeof value.source !== 'string'
  )
    throw Error('Missing block details.')
  const geometry = parseShape(value.geometry, 'Block boundary')
  const area = blockAreaHa(geometry)
  if (!(area > 0)) throw Error('The block boundary has no measurable area.')
  return { name: value.name, source: value.source, geometry, area, editor: 'editor' in value && value.editor === true }
}

export function CandidateBlock({
  candidate,
  projectName,
  plan,
  add,
  close,
}: {
  candidate: unknown
  projectName: string
  plan: Plan
  add: (next: Plan, id: string) => void
  close: () => void
}) {
  const { first, last } = standWindow(plan)
  const [year, setYear] = useState(first)
  let incoming
  try {
    incoming = parseCandidate(candidate)
  } catch (e) {
    return (
      <div role="alert" className="m-3 text-sm">
        {e instanceof Error ? e.message : 'Invalid block boundary.'}{' '}
        <Button variant="outline" onClick={close}>
          Dismiss
        </Button>
      </div>
    )
  }
  const { name, source, geometry, area, editor } = incoming
  const signature = shapeSignature(geometry)
  const sameSource = plan.blocks.find((b) => b.source === source)
  const match = plan.blocks.find((b) => b.shapes.some((s) => shapeSignature(s.geometry) === signature))
  const duplicate = match ?? (editor ? undefined : sameSource)
  // A re-shaped editor block is a version of a proposal. Keep its original footprint and
  // only change the schedule being reviewed after an explicit confirmation.
  const revised = editor && !match ? sameSource : undefined
  const schedule = plan.schedules.find((s) => s.id === plan.reviewSchedule)!
  return (
    <section aria-label="Candidate block" className="m-3 space-y-2 rounded-lg border border-primary/40 p-3 text-sm">
      <h3 className="font-semibold">
        {name} · {area.toFixed(2)} ha gross
      </h3>
      <p className="text-xs text-muted-foreground">{source}</p>
      <p>Project · {projectName}</p>
      {duplicate ? (
        <p>
          Already in this plan as {duplicate.name}. Current boundary in {schedule.name} ·{' '}
          {shapeOf(duplicate, requestedEntry(plan, schedule.id, duplicate.id)).name}.
        </p>
      ) : revised ? (
        <p>
          {revised.name} has a different boundary in this plan. Save this version and use it in {schedule.name}? The
          previous boundary stays available. Schedules following {schedule.name} may also change.
        </p>
      ) : (
        <>
          <p>
            Add to {schedule.name}.{' '}
            {editor ? 'Choose the planned cut year.' : 'Choose the planned cut year independently of the auction date.'}
          </p>
          <NumberField
            label="Proposed harvest year"
            value={year}
            min={first}
            max={last}
            step={1}
            onValueChange={setYear}
          />
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {duplicate ? (
          <Button size="sm" onClick={() => add(plan, duplicate.id)}>
            Select existing block
          </Button>
        ) : revised ? (
          <Button
            size="sm"
            onClick={() => {
              const entry = requestedEntry(plan, schedule.id, revised.id)
              const version = addShape(plan, revised.id, 'Revision ' + revised.shapes.length, geometry)
              add(setEntry(version.plan, schedule.id, revised.id, { ...entry, shape: version.id }), revised.id)
            }}
          >
            Use revised boundary
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!Number.isInteger(year) || year < first || year > last}
            onClick={() => {
              const imported = importBlocks(plan, { type: 'Feature', properties: { name, year }, geometry }, source)
              add(imported.plan, imported.added[0])
            }}
          >
            Add to plan
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={close}>
          Cancel
        </Button>
      </div>
    </section>
  )
}
