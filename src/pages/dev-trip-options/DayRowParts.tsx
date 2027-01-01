/** The rows of an open day: a stop, and getting to the next one with its trains by the clock. */
import { Bus, ChevronDown, ChevronUp, ExternalLink, Eye, Footprints, Ship, TrainFront } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { FORM_INPUT_CLASS } from '@/components/ui/form-field'
import { Button } from '@/components/ui/button'
import { TextButton } from '@/components/ui/text-button'
import { duration, shortDate } from '@/lib/tripOptions/format'
import { shown } from '@/lib/tripOptions/currency'
import type { TripOptions } from '@/lib/tripOptions/model'
import { partyOf } from '@/lib/tripOptions/party'
import { tripJourneys, wayName } from '@/lib/tripOptions/places'
import { minutesOf } from '@/lib/tripOptions/resolve'
import {
  hasTimes,
  hourOf,
  letterOf,
  sightsOn,
  stepWords,
  stopsOnWay,
  timeJourney,
  trainRide,
  type Run,
  type SeenOnWay,
  type TimedStep,
} from '@/lib/tripOptions/trains'
import { takeWay, wayKey } from '@/lib/tripOptions/ways'
import { cn } from '@/lib/utils'
import type { DayRow } from './dayRows'
import { sightMark, stepMark, wayMark, type Mark } from './marks'
import { MarkButton, usePicked, usePointAt, usePointing } from './Pointing'
import { ExternalLinks, YOU, type Edit } from './shared'
import { Dot } from './WayParts'

export const HOUR = 'flex w-full items-start gap-2 px-2 py-1.5 leading-5 touch:py-2.5'

export const Time = ({ children }: { children: ReactNode }) => (
  <span className="w-9 shrink-0 tabular-nums text-muted-foreground">{children}</span>
)
/** Between the time and the words: the number of a place, the letter of a station, or how you get there. */
export const Slot = ({ children }: { children?: ReactNode }) => (
  <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">{children}</span>
)
/** The number a place has on the map. */
export const Turn = ({ colour, children }: { colour: string; children: ReactNode }) => (
  <span
    className="flex size-5 items-center justify-center rounded-full text-2xs font-semibold text-white"
    style={{ backgroundColor: colour }}
  >
    {children}
  </span>
)
/** The letter a station has on the map. */
export const Letter = ({ children }: { children: ReactNode }) => (
  <span className="flex size-5 items-center justify-center rounded-sm border border-foreground bg-background text-2xs font-semibold text-foreground">
    {children}
  </span>
)

/** "Meiji Jingu · Walk under the torii": what it is, and under it what is there. */
export function Words({ label, until, quiet }: { label: string; until?: string; quiet: boolean }) {
  const [name, ...rest] = label.split(' · ')
  const detail = [...rest, ...(until ? [`until ${until}`] : [])].join(' · ')
  return (
    <span className="min-w-0 flex-1">
      <span className={cn('block', quiet ? 'text-muted-foreground' : 'font-medium')}>{name}</span>
      {detail && <span className="block text-muted-foreground first-letter:uppercase">{detail}</span>}
    </span>
  )
}

const VEHICLE_ICONS = { bus: Bus, boat: Ship } as const

/** The other ways this leg can be gone, soonest there first, by the trains of that day where they are known. */
function otherWays(trip: TripOptions, journey: number, planned: number, date: string, depart: number) {
  const all = tripJourneys(trip)
  const arrives = (index: number) => timeJourney(trip, all[index], date, depart).at(-1)?.to ?? depart
  const now = arrives(journey)
  const { fare } = all[journey]
  return all
    .flatMap((way, index) =>
      index !== journey && wayKey(way) === wayKey(all[journey]) && (index === planned || way.id)
        ? [
            {
              index,
              way,
              gain: now - arrives(index),
              /** What it costs everyone more than the way taken, or less. */
              more: way.fare === undefined || fare === undefined ? undefined : (way.fare - fare) * partyOf(trip),
            },
          ]
        : [],
    )
    .sort((a, b) => b.gain - a.gain)
}

function OtherWays({
  trip,
  journey,
  planned,
  date,
  depart,
  edit,
}: {
  trip: TripOptions
  journey: number
  planned: number
  date: string
  depart: number
  edit: Edit
}) {
  const { pick } = usePointing()
  return otherWays(trip, journey, planned, date, depart).map(({ index, way, gain, more }) => (
    <div key={index} className="mx-2 flex items-start justify-between gap-3 rounded-md border bg-background p-2">
      <span className="min-w-0">
        <span className="block font-medium">{index === planned ? `As planned: ${wayName(way)}` : wayName(way)}</span>
        <span className="block text-muted-foreground">
          {[
            gain ? `${duration(Math.abs(gain))} ${gain > 0 ? 'sooner' : 'later'}` : 'Same time',
            more
              ? `${shown(trip, Math.abs(more))} ${more < 0 ? 'less' : 'more'} for everyone`
              : more === 0 && 'same fare',
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {way.note && index !== planned && <span className="block text-muted-foreground">{way.note}</span>}
      </span>
      <Button
        size="xs"
        variant="outline"
        className="shrink-0"
        onClick={() => {
          void edit((t) => takeWay(t, way, index === planned ? null : (way.id ?? null), YOU))
          pick(wayMark(index))
        }}
      >
        {index === planned ? 'Go back' : 'Use this'}
      </Button>
    </div>
  ))
}

/** Getting from one place to the next in one row. A walk is all there; one with rides opens into them. */
export function WayRow({
  trip,
  row: { journey, steps, planned = journey },
  date,
  onWay,
  edit,
}: {
  trip: TripOptions
  row: Extract<DayRow, { kind: 'way' }>
  date: string
  onWay: (journey: number) => void
  edit: Edit
}) {
  const picked = usePicked()
  const { pick, clear } = usePointing()
  const pointAt = usePointAt()
  const trek = tripJourneys(trip)[journey]
  const mine = picked?.mark.way === journey
  const [open, setOpen] = useState(mine)
  // A stretch clicked on the map has its row in here.
  const [seen, setSeen] = useState(picked)
  if (picked !== seen) {
    setSeen(picked)
    if (mine && picked.onMap) setOpen(true)
  }
  const rides = trek.steps.filter(({ mode }) => mode === 'ride')
  const goal = trip.places[trek.to]?.name
  const sights = rides.flatMap((step) => sightsOn(trip, step))

  // Closed, a row tells of the soonest other way and of the cheapest, once each.
  const others = otherWays(trip, journey, planned, date, minutesOf(steps[0].from))
  const [cheapest] = [...others].sort((a, b) => (a.more ?? 0) - (b.more ?? 0))
  const hints = [
    ...new Set([...(others[0]?.gain >= 5 ? [others[0]] : []), ...((cheapest?.more ?? 0) < 0 ? [cheapest] : [])]),
  ]

  if (!rides.length && trek.steps.length === 1) {
    const { detail } = stepWords(trip, journey, 0)
    return (
      <li className="flex items-start">
        <MarkButton
          mark={stepMark(trip, journey, 0) ?? wayMark(journey)}
          className={cn(HOUR, 'min-w-0 flex-1 text-muted-foreground')}
        >
          <Time>{steps[0].from}</Time>
          <Slot>
            <Footprints className="size-4" aria-hidden />
          </Slot>
          <span className="min-w-0 flex-1">
            <span className="block">Walk to {goal}</span>
            {detail && <span className="block">{detail}</span>}
          </span>
          <span className="shrink-0 tabular-nums">{duration(trek.minutes)}</span>
        </MarkButton>
        {trek.url && (
          <a
            href={trek.url}
            target="_blank"
            rel="noreferrer"
            title="Directions"
            aria-label={`Directions to ${goal}`}
            className="flex w-8 shrink-0 justify-center rounded-md py-2 text-muted-foreground hover:bg-muted hover:text-foreground touch:py-3"
          >
            <ExternalLink className="size-3.5" aria-hidden />
          </a>
        )}
      </li>
    )
  }

  const vehicle = rides.every((ride) => ride.vehicle === rides[0].vehicle) ? rides[0]?.vehicle : undefined
  const Icon = !rides.length
    ? Footprints
    : vehicle === 'bus' || vehicle === 'boat'
      ? VEHICLE_ICONS[vehicle]
      : TrainFront
  const Chevron = open ? ChevronUp : ChevronDown
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        className={cn(HOUR, 'rounded-md text-left text-muted-foreground hover:bg-muted', mine && 'bg-muted')}
        onClick={() => {
          setOpen(!open)
          if (mine && open) clear()
          else if (!mine && !open) pick(wayMark(journey))
        }}
        {...pointAt(wayMark(journey))}
      >
        <Time>{steps[0].from}</Time>
        <Slot>
          <Icon className="size-4" aria-hidden />
        </Slot>
        <span className="min-w-0 flex-1">
          <span className="block">
            {rides.length ? 'To' : 'Walk to'} {goal}
          </span>
          {!open && !!rides.length && (
            <span className="flex flex-wrap gap-x-3">
              {rides.map(({ line, label, colour }, index) => (
                <span key={index} className="inline-flex items-center gap-1.5">
                  <Dot colour={colour} /> {line || label}
                </span>
              ))}
            </span>
          )}
          {!open &&
            hints.map(({ index, way, gain, more = 0 }) => (
              <span key={index} className="block text-primary">
                {[gain >= 5 && `${duration(gain)} sooner`, more < 0 && `${shown(trip, -more)} less`]
                  .filter(Boolean)
                  .join(', ')}
                : {wayName(way)}
              </span>
            ))}
          {!open && !!sights.length && (
            <span className="flex items-start gap-1.5">
              <Eye className="mt-0.5 size-3.5 shrink-0" aria-label="On the way" />
              {sights.map(({ name }) => name).join(', ')}
            </span>
          )}
        </span>
        <span className="shrink-0 tabular-nums">{duration(trek.minutes)}</span>
        <Chevron className="mt-0.5 size-4 shrink-0" aria-hidden />
      </button>
      {open && (
        <div className="mb-1 space-y-1 border-b pb-2">
          <OtherWays {...{ trip, journey, planned, date, edit }} depart={minutesOf(steps[0].from)} />
          <ByTheClock key={journey} trip={trip} way={journey} date={date} depart={minutesOf(steps[0].from)} />
          <p className="flex flex-wrap gap-x-3 px-2">
            <TextButton tone="primary" className="font-normal" onClick={() => onWay(journey)}>
              Other ways and fares
            </TextButton>
            {trek.url && <ExternalLinks links={[{ title: 'Directions', url: trek.url }]} />}
          </p>
        </div>
      )}
    </li>
  )
}

/** The steps with the trains they get. Leaving later, or taking another train, moves everything after it. */
function ByTheClock({ trip, way, date, depart }: { trip: TripOptions; way: number; date: string; depart: number }) {
  const [leave, setLeave] = useState(depart)
  const [picks, setPicks] = useState<Record<number, number>>({})
  const journey = tripJourneys(trip)[way]
  const timed = timeJourney(trip, journey, date, leave, picks)
  const known = hasTimes(trip, journey, date)
  const stops = stopsOnWay(journey)
  const last = timed[timed.length - 1]
  const late = last.to - depart - journey.minutes
  const moved = leave !== depart || Object.keys(picks).length > 0
  const take = (part: number, dep: number) =>
    // What was picked after it was for another connection.
    setPicks({ ...Object.fromEntries(Object.entries(picks).filter(([other]) => Number(other) < part)), [part]: dep })
  return (
    <>
      {known && (
        <div className="flex items-center gap-2 px-2 pt-1">
          <label className="flex items-center gap-2">
            Leave at
            <input
              type="time"
              className={cn(FORM_INPUT_CLASS, 'w-auto py-1 text-xs')}
              value={hourOf(leave)}
              onChange={({ target }) => {
                if (!target.value) return
                setLeave(minutesOf(target.value))
                setPicks({})
              }}
            />
          </label>
          {moved && (
            <TextButton
              onClick={() => {
                setLeave(depart)
                setPicks({})
              }}
            >
              Back to the plan
            </TextButton>
          )}
        </div>
      )}
      <ol>
        {timed.map((item) => (
          <StepRow key={item.part} {...{ trip, way, item, stops }} onTake={(dep) => take(item.part, dep)} />
        ))}
        {known && !last.over && (
          <li className={cn(HOUR, 'py-1')} data-testid="arrival">
            <Time>{hourOf(last.to)}</Time>
            <Slot />
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{trip.places[journey.to]?.name}</span>
              <span className={cn('block', late > 5 ? 'text-warning' : 'text-muted-foreground')}>
                {late > 0
                  ? `${duration(late)} later than planned`
                  : late < 0
                    ? `${duration(late)} sooner than planned`
                    : 'As planned'}
              </span>
            </span>
          </li>
        )}
      </ol>
      {known && (
        <p className="px-2 text-2xs text-muted-foreground">
          Train times for {shortDate(date)}
          {trip.trains?.checked && `, looked up ${shortDate(trip.trains.checked)}`}. Check the signs that day.
        </p>
      )}
    </>
  )
}

/** Something that comes past the window, when and on which side. */
function SightRow({ sight, leaves, mark }: { sight: SeenOnWay; leaves: number; mark: Mark }) {
  const { name, note, side, seats, after, until } = sight
  const picked = usePicked()?.mark.key === mark.key
  const at = (minutes: number) => hourOf(Math.round(leaves + minutes))
  return (
    <MarkButton mark={mark} className={cn(HOUR, 'py-1')}>
      <Time>{at(after)}</Time>
      <Slot>
        <Eye className="size-4" aria-hidden />
      </Slot>
      <span className="min-w-0 flex-1">
        <span className="block">{name}</span>
        <span className="block text-muted-foreground first-letter:uppercase">
          {[side === 'both' ? 'on both sides' : side && `on the ${side}`, seats, until && `until about ${at(until)}`]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {picked && note && <span className="block text-muted-foreground">{note}</span>}
      </span>
    </MarkButton>
  )
}

function StepRow({
  trip,
  way,
  item: { part, step, from, to, run, sooner, later = [], missed, stay, over },
  stops,
  onTake,
}: {
  trip: TripOptions
  way: number
  item: TimedStep
  stops: string[]
  onTake: (dep: number) => void
}) {
  const { title, detail } = stepWords(trip, way, part)
  const ride = trainRide(trip, step)
  const letter = step.from ? stops.indexOf(step.from) : -1
  const sign = [ride?.platform && `Platform ${ride.platform}`, ride?.towards && `towards ${ride.towards}`]
    .filter(Boolean)
    .join(', ')
  const chip = (other: Run) => (
    <button
      key={other.dep}
      type="button"
      className="rounded border px-1.5 py-0.5 tabular-nums hover:bg-muted touch:px-2.5 touch:py-2"
      title={`Take the ${hourOf(other.dep)}${other.name ? `, ${other.name}` : ''}`}
      onClick={() => onTake(other.dep)}
    >
      {hourOf(other.dep)}
      {other.through && ' · no change'}
    </button>
  )
  return (
    <li>
      <MarkButton mark={stepMark(trip, way, part)} className={cn(HOUR, 'py-1')}>
        <Time>{over ? '' : hourOf(from)}</Time>
        <Slot>
          {step.mode === 'ride' && letter >= 0 ? (
            <Letter>{letterOf(letter)}</Letter>
          ) : (
            step.mode === 'walk' && <Footprints className="size-4" aria-hidden />
          )}
        </Slot>
        <span className="min-w-0 flex-1">
          <span className={cn('block', step.mode === 'ride' ? 'font-medium' : 'text-muted-foreground')}>
            {stay ? 'Stay on, the train goes on' : title}
            {step.mode === 'ride' && <Dot colour={step.colour} className="ml-1.5 inline-block align-middle" />}
          </span>
          {(sign || run?.to) && (
            <span className="block text-muted-foreground first-letter:uppercase">{sign || `towards ${run?.to}`}</span>
          )}
          {run?.name && !detail?.includes(run.name) && <span className="block text-muted-foreground">{run.name}</span>}
          {detail && !stay && <span className="block text-muted-foreground">{detail}</span>}
          {run?.through && <span className="block text-success">Goes straight on, no change</span>}
          {missed && (
            <span className="block text-warning">
              You miss the {hourOf(missed.dep)}
              {missed.name && `, ${missed.name}`}
            </span>
          )}
          {over && <span className="block text-warning">No train any more that day</span>}
        </span>
        {!over && !stay && <span className="shrink-0 tabular-nums text-muted-foreground">{duration(to - from)}</span>}
      </MarkButton>
      {!over &&
        sightsOn(trip, step).map((sight) => (
          <SightRow key={sight.id} sight={sight} leaves={from} mark={sightMark(sight, way, part)} />
        ))}
      {(sooner || !!later.length) && (
        <p className="flex flex-wrap items-center gap-1 pb-1.5 pl-[4.75rem] pr-2 text-2xs text-muted-foreground">
          {sooner && (
            <>
              If you hurry {chip(sooner)} <span className="pl-1" />
            </>
          )}
          {!!later.length && <>Next {later.map(chip)}</>}
        </p>
      )}
    </li>
  )
}
