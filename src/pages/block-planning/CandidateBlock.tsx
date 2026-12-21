import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/form-field'
import { blockAreaHa } from '@/lib/forestry/blockSheet/blockFacts'
import { shapeSignature } from '@/lib/geo/shapeSignature'
import { importBlocks } from './imports'
import { parseShape, standWindow, type Plan } from './plan'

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
  const geometry = parseShape(value.geometry, 'Sale boundary')
  const area = blockAreaHa(geometry)
  if (!(area > 0)) throw Error('The sale boundary has no measurable area.')
  return { name: value.name, source: value.source, geometry, area }
}

export function CandidateBlock({
  candidate,
  plan,
  add,
  close,
}: {
  candidate: unknown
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
        {e instanceof Error ? e.message : 'Invalid sale boundary.'}{' '}
        <Button variant="outline" onClick={close}>
          Dismiss
        </Button>
      </div>
    )
  }
  const { name, source, geometry, area } = incoming
  const signature = shapeSignature(geometry)
  const duplicate = plan.blocks.find(
    (b) => b.source === source || b.shapes.some((s) => shapeSignature(s.geometry) === signature),
  )
  const schedule = plan.schedules.find((s) => s.id === plan.reviewSchedule)!
  return (
    <section aria-label="Candidate block" className="m-3 space-y-2 rounded-lg border border-primary/40 p-3 text-sm">
      <h3 className="font-semibold">
        {name} · {area.toFixed(2)} ha gross
      </h3>
      <p className="text-xs text-muted-foreground">{source}</p>
      {duplicate ? (
        <p>Already in this plan as {duplicate.name}.</p>
      ) : (
        <>
          <p>Add to {schedule.name}. Choose the planned cut year independently of the auction date.</p>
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
