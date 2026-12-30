/** Ways of getting somewhere: the steps of one, and the lines of its rides as chips. */
import { shown } from '@/lib/tripOptions/currency'
import { duration } from '@/lib/tripOptions/format'
import type { JourneyStep, TripJourney, TripOptions } from '@/lib/tripOptions/model'
import { minutesBy } from '@/lib/tripOptions/places'
import { cn } from '@/lib/utils'

const Dot = ({ colour }: { colour?: string }) => (
  <span className="size-2 shrink-0 rounded-full bg-muted-foreground" style={{ backgroundColor: colour }} aria-hidden />
)

export function LineChips({ lines }: { lines: { name: string; colour?: string }[] }) {
  return (
    <span className="flex flex-wrap gap-1">
      {lines.map(({ name, colour }) => (
        <span key={name} className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-2xs">
          <Dot colour={colour} /> {name}
        </span>
      ))}
    </span>
  )
}

const MODE = { walk: 'on foot', wait: 'waiting', ride: 'moving' } as const
/** "10 min moving, 15 min waiting, 3 min on foot". */
export const partsInWords = (journey: Pick<TripJourney, 'steps'>) => {
  const by = minutesBy(journey)
  return (['ride', 'wait', 'walk'] as const)
    .filter((mode) => by[mode])
    .map((mode) => `${duration(by[mode])} ${MODE[mode]}`)
    .join(', ')
}

/** How long each part takes, side by side, rides in the colour of their line. */
export function StepBar({ steps }: { steps: JourneyStep[] }) {
  return (
    <span className="flex h-2 gap-px overflow-hidden rounded-full" aria-hidden>
      {steps.map(({ mode, minutes, colour }, index) => (
        <span
          key={index}
          className={cn('bg-muted-foreground', mode === 'walk' && 'opacity-50', mode === 'wait' && 'opacity-25')}
          style={{ flexGrow: minutes, flexBasis: 0, backgroundColor: mode === 'ride' ? colour : undefined }}
        />
      ))}
    </span>
  )
}

export function StepList({ steps }: { steps: JourneyStep[] }) {
  return (
    <ol className="space-y-1">
      {steps.map(({ label, minutes, mode, colour }, index) => (
        <li key={index} className="flex items-baseline gap-3">
          <span className="w-14 shrink-0 text-right tabular-nums">{duration(minutes)}</span>
          <span className={cn('flex items-baseline gap-1.5', mode !== 'ride' && 'text-muted-foreground')}>
            {mode === 'ride' && <Dot colour={colour} />} {label}
          </span>
        </li>
      ))}
    </ol>
  )
}

export const fareWords = (trip: TripOptions, party: number, fare?: number) =>
  fare === undefined
    ? 'Fare not known'
    : `${shown(trip, fare)} each way${party > 1 ? ` each, ${shown(trip, fare * party)} for ${party}` : ''}`
