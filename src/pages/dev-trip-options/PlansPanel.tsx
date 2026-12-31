/** Whole plans: named sets of choices to take in one step, and other trips that were priced to compare. */
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DisclosureCard } from '@/components/ui/disclosure'
import { insetBox } from '@/components/ui/inset-box'
import { SidebarSection } from '@/components/ui/map-panels'
import { shown } from '@/lib/tripOptions/currency'
import { chooseAll } from '@/lib/tripOptions/edits'
import { duration } from '@/lib/tripOptions/format'
import type { TripOptions, TripPreset, TripScenario } from '@/lib/tripOptions/model'
import { choiceChanges, resolveTrip, type ResolvedTrip } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { Change, Money, YOU, plural, type Edit } from './shared'

export function PlansPanel({
  trip,
  now,
  scenario,
  onScenario,
  onComparison,
  onDecision,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  scenario: string | null
  onScenario: (id: string | null) => void
  onComparison: (id: string) => void
  onDecision: (id: string) => void
  edit: Edit
}) {
  return (
    <>
      {!!trip.comparisons.length && (
        <SidebarSection title="Pros, cons and ratings" subtitle="Side by side. Looking changes nothing.">
          <ul className="-mx-2">
            {trip.comparisons.map(({ id, title, items }) => (
              <li key={id}>
                <button
                  type="button"
                  data-testid={`comparison-${id}`}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-muted"
                  onClick={() => onComparison(id)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium">{title}</span>
                    <span className="block text-xs text-muted-foreground">{items.length} compared</span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </SidebarSection>
      )}
      <WholeTrips {...{ trip, now, scenario, onScenario, onDecision, edit }} />
    </>
  )
}

export function WholeTrips({
  trip,
  now,
  scenario,
  onScenario,
  onDecision,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  /** The other trip that is open. */
  scenario: string | null
  onScenario: (id: string | null) => void
  onDecision: (id: string) => void
  edit: Edit
}) {
  const groups = [...new Set(trip.scenarios.map(({ group }) => group))]
  return (
    <>
      <SidebarSection title="Ready-made plans">
        {trip.presets.length ? (
          <div className="space-y-2">
            {trip.presets.map((preset) => (
              <Preset key={preset.id} {...{ trip, now, preset, onDecision, edit }} />
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">This trip has none.</p>
        )}
      </SidebarSection>
      {!!groups.length && (
        <SidebarSection title="Other trips to compare" subtitle="Rough totals. They do not change your plan.">
          <div className="space-y-2">
            {groups.map((group) => (
              <ScenarioGroup
                key={group}
                trip={trip}
                group={group}
                list={trip.scenarios.filter((item) => item.group === group)}
                open={scenario}
                onOpen={onScenario}
              />
            ))}
          </div>
        </SidebarSection>
      )}
    </>
  )
}

function Preset({
  trip,
  now,
  preset,
  onDecision,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  preset: TripPreset
  onDecision: (id: string) => void
  edit: Edit
}) {
  const chosen = { ...now.chosen, ...preset.chosen }
  const changes = choiceChanges(trip, now.chosen, chosen)
  const then = resolveTrip(trip, chosen)
  return (
    <div className={cn(insetBox({ padding: 'lg' }), 'space-y-2 text-xs')} data-testid={`preset-${preset.id}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">{preset.title}</h3>
          {preset.note && <p className="text-muted-foreground">{preset.note}</p>}
        </div>
        <div className="shrink-0 text-right">
          <p className="font-semibold">
            <Money trip={trip} amount={then.total} />
          </p>
          {!!changes.length && <Change trip={trip} amount={then.total - now.total} />}
        </div>
      </div>
      {changes.length ? (
        <DisclosureCard title={`Changes ${plural(changes.length, 'choice')}`}>
          <ul className="-mx-2">
            {changes.map(({ decision, before, after }) => (
              <li key={decision.id}>
                <button
                  type="button"
                  className="w-full rounded-md px-2 py-1 text-left hover:bg-muted touch:py-2"
                  onClick={() => onDecision(decision.id)}
                >
                  <span className="text-muted-foreground">{decision.title}:</span> {before?.title ?? 'nothing'} to{' '}
                  {after?.title ?? 'nothing'}
                  {before?.title === after?.title && after?.detail && ` (${after.detail})`}
                </button>
              </li>
            ))}
          </ul>
        </DisclosureCard>
      ) : (
        <p className="text-muted-foreground">This is your plan now.</p>
      )}
      {!!changes.length && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => void edit((t) => chooseAll(t, preset.chosen, `Took the plan: ${preset.title}`, YOU))}
        >
          Take this plan
        </Button>
      )}
    </div>
  )
}

function ScenarioGroup({
  trip,
  group,
  list,
  open,
  onOpen,
}: {
  trip: TripOptions
  group: string
  list: TripScenario[]
  open: string | null
  onOpen: (id: string | null) => void
}) {
  const [folded, setFolded] = useState(!list.some(({ id }) => id === open))
  const most = Math.max(...list.map(({ total }) => total ?? 0), 1)
  return (
    <DisclosureCard
      title={group}
      summary={plural(list.length, 'trip')}
      open={!folded}
      onOpenChange={(is) => setFolded(!is)}
    >
      <ul className="space-y-1">
        {list.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              aria-expanded={open === item.id}
              className="w-full space-y-1 rounded-md px-2 py-1.5 text-left hover:bg-muted"
              onClick={() => onOpen(open === item.id ? null : item.id)}
            >
              <span className="flex justify-between gap-2">
                <span className="font-medium">{item.title}</span>
                {item.total !== undefined && <Money trip={trip} amount={item.total} />}
              </span>
              {item.total !== undefined && (
                <span className="block h-1.5 rounded-full bg-muted" aria-hidden>
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${(item.total / most) * 100}%` }}
                  />
                </span>
              )}
            </button>
            {open === item.id && (
              <div className="space-y-2 px-2 pt-1 pb-2 text-muted-foreground">
                {item.note && <p>{item.note}</p>}
                {!!item.travelMinutes && <p>{duration(item.travelMinutes)} of travel</p>}
                {!!item.stays?.length && (
                  <p>{item.stays.map(({ place, nights }) => `${place} ${plural(nights, 'night')}`).join(', ')}</p>
                )}
                {!!item.days?.length && (
                  <ol className="list-decimal space-y-0.5 pl-5">
                    {item.days.map((day, index) => (
                      <li key={index}>{day}</li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <span className="sr-only">Bars compare totals up to {shown(trip, most)}.</span>
    </DisclosureCard>
  )
}
