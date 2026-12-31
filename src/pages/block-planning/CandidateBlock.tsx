import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { NumberField } from '@/components/ui/form-field'
import { addBlockFrom, addCandidates, parseCandidate, placementOf, reviseBlock } from './arrivals'
import { requestedEntry, shapeOf, standWindow, type Plan } from './plan'

export function CandidateBlock({
  candidate,
  projectId,
  projectName,
  plan,
  add,
  close,
}: {
  candidate: unknown
  projectId: string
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
  const place = placementOf(plan, incoming, projectId)
  // A re-shaped editor block is a version of a proposal. Keep its original footprint and
  // only change the schedule being reviewed after an explicit confirmation.
  const revised = place.kind === 'revision' ? place.block : undefined
  const duplicate = place.kind === 'held' ? place.block : undefined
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
          <Button size="sm" onClick={() => add(reviseBlock(plan, revised, geometry), revised.id)}>
            Use revised boundary
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={!Number.isInteger(year) || year < first || year > last}
            onClick={() => {
              const imported = addBlockFrom(plan, incoming, year)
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

/** Several boundaries at once, listed by what adding them does. */
export function CandidateBlocks({
  candidates,
  projectId,
  projectName,
  plan,
  add,
  close,
}: {
  candidates: unknown[]
  projectId: string
  projectName: string
  plan: Plan
  add: (next: Plan, id: string) => void
  close: () => void
}) {
  const { first, last } = standWindow(plan)
  const [year, setYear] = useState(first)
  let incoming
  try {
    incoming = candidates.map(parseCandidate)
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
  const schedule = plan.schedules.find((s) => s.id === plan.reviewSchedule)!
  const places = incoming.map((c) => placementOf(plan, c, projectId))
  const words = { new: 'New block', revision: 'New boundary for ', held: 'Already in the plan as ' }
  const adds = places.some((p) => p.kind !== 'held')
  const needsYear = places.some((p) => p.kind === 'new')
  return (
    <section aria-label="Candidate blocks" className="m-3 space-y-2 rounded-lg border border-primary/40 p-3 text-sm">
      <h3 className="font-semibold">
        {incoming.length} blocks · {incoming.reduce((n, c) => n + c.area, 0).toFixed(2)} ha gross
      </h3>
      <p>
        Project · {projectName} · {schedule.name}
      </p>
      <ul className="divide-y rounded-md border text-xs">
        {incoming.map((c, i) => {
          const place = places[i]
          return (
            <li key={i} className="flex flex-wrap justify-between gap-2 px-2 py-1.5">
              <span className="font-medium">
                {c.name} · {c.area.toFixed(2)} ha
              </span>
              <span className="text-muted-foreground">
                {words[place.kind]}
                {place.kind !== 'new' && place.block.name}
              </span>
            </li>
          )
        })}
      </ul>
      {places.some((p) => p.kind === 'revision') && (
        <p className="text-xs text-muted-foreground">
          Earlier boundaries stay available. Schedules following {schedule.name} may also change.
        </p>
      )}
      {needsYear && (
        <NumberField
          label="Harvest year for new blocks"
          value={year}
          min={first}
          max={last}
          step={1}
          onValueChange={setYear}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={!Number.isInteger(year) || year < first || year > last}
          onClick={() => {
            const made = addCandidates(plan, incoming, projectId, year)
            add(made.plan, made.ids[0])
          }}
        >
          {adds ? 'Update plan' : 'Continue'}
        </Button>
        <Button variant="outline" size="sm" onClick={close}>
          Cancel
        </Button>
      </div>
    </section>
  )
}
