/** Ways of getting somewhere: the steps of one, and the lines of its rides as chips. */
import { shown } from '@/lib/tripOptions/currency'
import { duration } from '@/lib/tripOptions/format'
import type { JourneyStep, TripJourney, TripOptions, Vehicle } from '@/lib/tripOptions/model'
import { minutesBy, tripJourneys } from '@/lib/tripOptions/places'
import { stepWords } from '@/lib/tripOptions/trains'
import { cn } from '@/lib/utils'
import { MarkButton } from './Pointing'
import { stepMark } from './marks'

export const VEHICLE_NAMES: Record<Vehicle, string> = {
  train: 'Train',
  bus: 'Bus',
  tram: 'Tram',
  boat: 'Boat',
  car: 'Car or taxi',
  bike: 'Bike',
  plane: 'Plane',
}

export const Dot = ({ colour, className }: { colour?: string; className?: string }) => (
  <span
    className={cn('size-2 shrink-0 rounded-full bg-muted-foreground', className)}
    style={{ backgroundColor: colour }}
    aria-hidden
  />
)

const CHIP = 'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-2xs'

/** The lines somewhere, each opening its own card with `onLine`. */
export function LineChips({
  lines,
  onLine,
}: {
  lines: { name: string; colour?: string }[]
  onLine?: (name: string) => void
}) {
  return (
    <span className="flex flex-wrap gap-1">
      {lines.map(({ name, colour }) =>
        onLine ? (
          <button
            key={name}
            type="button"
            className={cn(CHIP, 'touch:py-2 hover:bg-muted')}
            onClick={() => onLine(name)}
          >
            <Dot colour={colour} /> {name}
          </button>
        ) : (
          <span key={name} className={CHIP}>
            <Dot colour={colour} /> {name}
          </span>
        ),
      )}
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

function StepWords({ trip, way, part }: { trip: TripOptions; way: number; part: number }) {
  const { title, detail } = stepWords(trip, way, part)
  return (
    <span>
      {title}
      {detail && <span className="block text-muted-foreground">{detail}</span>}
    </span>
  )
}

/** The steps of a way. One that is drawn shows itself on the map. */
export function StepList({ trip, way }: { trip: TripOptions; way: number }) {
  return (
    <ol className="-mx-2">
      {tripJourneys(trip)[way].steps.map(({ minutes, mode, colour }, part) => (
        <li key={part}>
          <MarkButton
            mark={stepMark(trip, way, part)}
            className="flex w-full items-baseline gap-3 px-2 py-1 touch:py-2.5"
          >
            <span className="w-14 shrink-0 text-right tabular-nums">{duration(minutes)}</span>
            <span className={cn('flex items-baseline gap-1.5', mode !== 'ride' && 'text-muted-foreground')}>
              {mode === 'ride' && <Dot colour={colour} />} <StepWords {...{ trip, way, part }} />
            </span>
          </MarkButton>
        </li>
      ))}
    </ol>
  )
}

export const fareWords = (trip: TripOptions, party: number, fare?: number) =>
  fare === undefined
    ? 'Fare not known'
    : `${shown(trip, fare)} each way${party > 1 ? ` each, ${shown(trip, fare * party)} for ${party}` : ''}`
