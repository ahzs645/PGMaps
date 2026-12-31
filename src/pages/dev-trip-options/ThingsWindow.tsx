/**
 * What there is to do and the days to do it on, in one window: everything by category with its price, one thing in full
 * with each day it could go on, and the days beside it with what does not work about them.
 */
import { AlertTriangle, ArrowLeft, ChevronRight, MapPin, Star, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { DisclosureCard } from '@/components/ui/disclosure'
import { InlineAlert } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { shown } from '@/lib/tripOptions/currency'
import { duration, shortDate } from '@/lib/tripOptions/format'
import type { TripOptions, TripThing } from '@/lib/tripOptions/model'
import type { ResolvedDay, ResolvedTrip } from '@/lib/tripOptions/resolve'
import { workRule } from '@/lib/tripOptions/rules'
import {
  checkDays,
  dayChoices,
  daysOfThings,
  hoursWords,
  thingPrice,
  type DayChoice,
  type DayProblem,
} from '@/lib/tripOptions/thingChecks'
import { placeThings, removeThing, resetPlaced, wantThing } from '@/lib/tripOptions/thingEdits'
import { lengthWords, tripThings, wayTo } from '@/lib/tripOptions/things'
import { tripPlaces } from '@/lib/tripOptions/places'
import { cn } from '@/lib/utils'
import { FindingList } from './FindingList'
import { placeMark, type Mark } from './marks'
import { MoreToDo } from './MoreToDo'
import { PhotoStage, Thumb, type Photos } from './PhotoViews'
import { Change, ExternalLinks, PlaceLinks, YOU, plural, type Edit } from './shared'
import { VoteButtons } from './Votes'

const PLANNED = 'In the plan'
const WANTED = 'Wanted'
const ALL = 'All'

const dayWords = ({ index, date }: Pick<ResolvedDay, 'index' | 'date'>) => shortDate(date) || `Day ${index + 1}`

/** "¥2,400", "about ¥3,000", "Free", or nothing when no price is known. */
function priceWords(trip: TripOptions, thing: TripThing): string {
  const price = thingPrice(trip, thing)
  if (!price) return ''
  return price.amount ? `${price.estimate ? 'about ' : ''}${shown(trip, price.amount)}` : 'Free'
}

export function Problems({ problems, onThing }: { problems: DayProblem[]; onThing?: (id: string) => void }) {
  return (
    <ul className="space-y-1.5 text-xs">
      {problems.map(({ text, level, thing }) => (
        <li key={text} className="flex gap-2 leading-5">
          <AlertTriangle
            className={cn('mt-0.5 size-3.5 shrink-0', level === 'stop' ? 'text-warning' : 'text-muted-foreground')}
            aria-hidden
          />
          {thing && onThing ? (
            <button
              type="button"
              className="text-left underline-offset-2 hover:underline"
              onClick={() => onThing(thing)}
            >
              {text}
            </button>
          ) : (
            <span>{text}</span>
          )}
        </li>
      ))}
    </ul>
  )
}

export function ThingsWindow({
  trip,
  now,
  photos,
  thing: open,
  onThing,
  onDay,
  onMap,
  edit,
  phone,
}: {
  trip: TripOptions
  now: ResolvedTrip
  photos: Photos
  /** The one that is open, by its id. */
  thing: string | null
  onThing: (id: string | null) => void
  /** Leave the window for a day, or for where something is. */
  onDay: (day: number) => void
  onMap: (mark: Mark) => void
  edit: Edit
  phone: boolean
}) {
  const things = useMemo(() => tripThings(trip), [trip])
  const on = useMemo(() => daysOfThings(now), [now])
  const problems = useMemo(() => checkDays(trip, now), [trip, now])
  const [filter, setFilter] = useState(ALL)
  const [side, setSide] = useState<'things' | 'days'>('things')
  const wanted = (id: string) => trip.work.wantThings.includes(id)
  const filters = [
    ALL,
    PLANNED,
    ...(trip.work.wantThings.length ? [WANTED] : []),
    ...new Set(things.map(({ category }) => category)),
  ]
  const kept = filters.includes(filter) ? filter : ALL
  const listed = things.filter(
    ({ id, category }) =>
      kept === ALL || (kept === PLANNED ? on.has(id) : kept === WANTED ? wanted(id) : category === kept),
  )
  const thing = things.find(({ id }) => id === open)

  const { load } = photos
  const first = useMemo(() => things.flatMap((item) => item.photos?.[0]?.src ?? []).join('\n'), [things])
  useEffect(() => {
    if (first) load(first.split('\n'))
  }, [first, load])

  // On a phone a thing takes the whole window: it opens at its top, and back returns to its row.
  const root = useRef<HTMLDivElement>(null)
  const last = useRef<string | null>(null)
  useEffect(() => {
    if (!phone) return
    if (open) root.current?.scrollIntoView({ block: 'start' })
    else if (last.current)
      root.current?.querySelector(`[data-thing="${CSS.escape(last.current)}"]`)?.scrollIntoView({ block: 'center' })
    last.current = open
  }, [phone, open])

  const list = (
    <>
      <div className="flex flex-wrap gap-1.5 border-b p-3" role="group" aria-label="Show">
        {filters.map((name) => (
          <Button
            key={name}
            size="xs"
            variant={name === kept ? 'secondary' : 'outline'}
            aria-pressed={name === kept}
            onClick={() => setFilter(name)}
          >
            {name}
          </Button>
        ))}
      </div>
      <ul className="divide-y">
        {listed.map((item) => {
          const day = on.get(item.id)
          return (
            <li key={item.id} className="relative">
              <button
                type="button"
                data-testid={`thing-${item.id}`}
                data-thing={item.id}
                aria-current={item === thing}
                className={cn(
                  'flex w-full gap-3 p-3 pr-11 text-left hover:bg-muted',
                  item === thing && 'bg-muted ring-2 ring-primary ring-inset',
                )}
                onClick={() => onThing(item.id)}
              >
                {!!item.photos?.length && <Thumb photos={photos} photo={item.photos[0]} />}
                <span className="min-w-0 flex-1 text-xs">
                  <span className="block text-sm font-semibold">{item.title}</span>
                  <span className="block font-medium tabular-nums">{priceWords(trip, item) || 'No price yet'}</span>
                  <span className="block text-muted-foreground">
                    {[lengthWords(item.minutes), item.onTheWay ? 'On the way' : item.areas?.join(', ')]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <span className="mt-1 flex flex-wrap gap-1 empty:hidden">
                    {day !== undefined && <Badge tone="info">{dayWords(now.days[day])}</Badge>}
                    {item.badge && <Badge variant="outline">{item.badge}</Badge>}
                  </span>
                </span>
              </button>
              <Button
                size="icon-xs"
                variant="ghost"
                className="absolute top-2 right-2"
                aria-pressed={wanted(item.id)}
                aria-label={`Want to do ${item.title}`}
                onClick={() => void edit((t) => wantThing(t, item.id, !wanted(item.id), YOU))}
              >
                <Star className={cn(wanted(item.id) && 'fill-current text-warning')} />
              </Button>
            </li>
          )
        })}
      </ul>
      {!listed.length && <p className="p-3 text-xs text-muted-foreground">Nothing here yet.</p>}
      <div className="border-t p-3">
        <MoreToDo trip={trip} edit={edit} onAdded={onThing} />
      </div>
    </>
  )
  const days = <DayBoard {...{ trip, now, problems, onThing, onDay, edit }} categories={things} />
  const detail = thing && (
    <ThingDetail
      key={thing.id}
      {...{ trip, now, thing, photos, edit, onThing, onDay, onMap }}
      problems={problems.filter((problem) => problem.thing === thing.id)}
    />
  )
  const back = (words: string) => (
    <Button size="sm" variant="ghost" className="mt-2 ml-1" onClick={() => onThing(null)}>
      <ArrowLeft aria-hidden /> {words}
    </Button>
  )

  if (phone)
    return (
      <div ref={root} className="min-h-full">
        {thing ? (
          <>
            {back(side === 'days' ? 'All days' : 'Everything to do')}
            {detail}
          </>
        ) : (
          <>
            <div className="border-b p-3">
              <SegmentedControl
                label="What to look at"
                size="sm"
                fullWidth
                className="w-full"
                value={side}
                options={[
                  { value: 'things', label: 'Things to do' },
                  { value: 'days', label: problems.length ? `Days (${problems.length} to check)` : 'Days' },
                ]}
                onChange={setSide}
              />
            </div>
            {side === 'things' ? list : days}
          </>
        )}
      </div>
    )
  return (
    <div className="grid h-full min-h-0 grid-cols-[22rem_minmax(0,1fr)] grid-rows-[minmax(0,1fr)]">
      <div className="overflow-y-auto border-r">{list}</div>
      <div className="overflow-y-auto" key={thing?.id ?? 'days'}>
        {thing ? (
          <>
            {back('All days')}
            {detail}
          </>
        ) : (
          days
        )}
      </div>
    </div>
  )
}

/** Every day with what is on it, and above them what does not work. */
function DayBoard({
  trip,
  now,
  problems,
  categories,
  onThing,
  onDay,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  problems: DayProblem[]
  categories: TripThing[]
  onThing: (id: string) => void
  onDay: (day: number) => void
  edit: Edit
}) {
  const known = new Set(categories.map(({ id }) => id))
  const moved = Object.keys(trip.work.placed).length
  return (
    <div className="space-y-4 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">The days</h3>
          <p className="text-xs text-muted-foreground">Open something to do to put it on a day, move it or drop it.</p>
        </div>
        {!!moved && (
          <Button size="xs" variant="ghost" onClick={() => void edit((t) => resetPlaced(t, YOU))}>
            Undo all {plural(moved, 'move')}
          </Button>
        )}
      </div>
      {problems.length ? (
        <InlineAlert tone="warning" title={`${plural(problems.length, 'thing')} to sort out`}>
          <Problems problems={problems} onThing={onThing} />
        </InlineAlert>
      ) : (
        <InlineAlert tone="success">Everything is open, near where you sleep, and fits its day.</InlineAlert>
      )}
      <ol className="grid gap-2 md:grid-cols-2">
        {now.days.map((day) => {
          const wrong = problems.some((problem) => problem.day === day.index && problem.level === 'stop')
          const area = now.beds[day.index]?.area
          return (
            <li
              key={day.index}
              className="space-y-1.5 rounded-lg border p-3 text-xs"
              data-testid={`board-${day.index + 1}`}
            >
              <p className="flex justify-between gap-2 text-muted-foreground">
                <span>
                  Day {day.index + 1}
                  {day.date && ` · ${shortDate(day.date)}`}
                </span>
                <span>{area && `Night in ${area}`}</span>
              </p>
              <button
                type="button"
                title="Open this day"
                className="flex items-center gap-1.5 text-left text-sm font-medium underline-offset-2 hover:underline touch:py-2"
                onClick={() => onDay(day.index)}
              >
                {wrong && <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-label="Something is wrong" />}
                {day.plan?.title || 'Nothing planned'}
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              </button>
              {!!day.things.length && (
                <ul className="flex flex-wrap gap-1.5">
                  {day.things.map(({ id, title, arrive, leave }) => (
                    <li key={id}>
                      <Button size="xs" variant="outline" disabled={!known.has(id)} onClick={() => onThing(id)}>
                        {title}
                        {arrive && (
                          <span className="font-normal text-muted-foreground tabular-nums">
                            {arrive}–{leave}
                          </span>
                        )}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** A day it is on or could go on, what makes room for it and what that costs. */
function DayRow({
  trip,
  now,
  choice: { day, here, moves, placed, arrive, change, detour },
  moving,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  choice: DayChoice
  /** It is on another day now. */
  moving: boolean
  edit: Edit
}) {
  const makesRoom = moves.map(({ title, to }) =>
    to === null ? `Instead of ${title}` : `Swaps with ${title}, which goes to ${dayWords(now.days[to])}`,
  )
  const does = here ? 'In the plan' : makesRoom.join('. ') || 'Fits'
  const drive =
    detour === undefined ? '' : detour ? `, on the drive, which gets ${duration(detour)} longer` : ', on the drive'
  const swaps = moves.some(({ to }) => to !== null)
  return (
    <li
      data-testid={`choice-${day + 1}`}
      className={cn('flex min-h-11 items-center gap-3 px-3 py-2', here && 'bg-muted')}
    >
      <span className="w-20 shrink-0 font-medium">{dayWords(now.days[day])}</span>
      <span className="min-w-0 flex-1 leading-5">
        {does}
        {drive}
        {arrive && `, from ${arrive}`}
        {!here && (
          <span className="block">
            {change ? (
              <Change trip={trip} amount={change} />
            ) : (
              <span className="text-muted-foreground">Same price</span>
            )}
          </span>
        )}
      </span>
      {!here && (
        <Button size="xs" variant="outline" onClick={() => void edit((t) => placeThings(t, placed, YOU))}>
          {swaps ? 'Swap' : moves.length ? 'Replace' : moving ? 'Move here' : 'Add'}
        </Button>
      )}
    </li>
  )
}

function ThingDetail({
  trip,
  now,
  thing,
  photos,
  problems,
  onThing,
  onDay,
  onMap,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  thing: TripThing
  photos: Photos
  problems: DayProblem[]
  onThing: (id: string | null) => void
  onDay: (day: number) => void
  onMap: (mark: Mark) => void
  edit: Edit
}) {
  const choices = useMemo(() => dayChoices(trip, thing.id, now), [trip, thing.id, now])
  const here = choices.find((choice) => choice.here)
  const shut = choices.filter((choice) => !choice.here && choice.problems.length > 0)
  const days = choices.filter((choice) => !shut.includes(choice))
  const bed = now.beds.find((night) => night && (!thing.areas || (night.area && thing.areas.includes(night.area))))
  const way = wayTo(trip, thing, bed)
  const price = thingPrice(trip, thing)
  const at = thing.at ?? (thing.place ? tripPlaces(trip)[thing.place]?.at : undefined)
  const facts: [string, string][] = [
    ['Time there', duration(thing.minutes)],
    [
      'Getting there',
      thing.onTheWay
        ? thing.travel?.minutes
          ? `A stop on the way, ${duration(thing.travel.minutes)} off the road`
          : 'A stop on the way'
        : `${way.how === 'known' ? '' : 'About '}${duration(way.minutes)} one way${way.fare ? `, ${shown(trip, way.fare)} each` : ''}${thing.travel?.from && way.how === 'said' ? ` from ${thing.travel.from}` : ''}`,
    ],
    ...(hoursWords(thing) ? ([['Open', hoursWords(thing)]] as [string, string][]) : []),
    ...(thing.facts ?? []),
  ]
  return (
    <article className="space-y-5 p-4" aria-label={thing.title}>
      <PhotoStage photos={photos} list={thing.photos} />
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-lg font-semibold">{thing.title}</h3>
          <Badge variant="outline">{thing.category}</Badge>
          {here && <Badge tone="info">{dayWords(now.days[here.day])}</Badge>}
        </div>
        {thing.summary && <p className="text-sm leading-6 text-muted-foreground">{thing.summary}</p>}
        {(at || here) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {at && (
              <Button
                size="xs"
                variant="outline"
                onClick={() => onMap(placeMark(thing.place ?? thing.id, { name: thing.title, at }))}
              >
                <MapPin aria-hidden /> Show on the map
              </Button>
            )}
            {here && (
              <Button size="xs" variant="outline" onClick={() => onDay(here.day)}>
                Open its day
              </Button>
            )}
          </div>
        )}
      </header>
      {!!problems.length && (
        <InlineAlert tone="warning">
          <Problems problems={problems} />
        </InlineAlert>
      )}

      <section className="space-y-1 text-xs">
        <h4 className="text-sm font-semibold">What it costs</h4>
        <p className="text-base font-semibold tabular-nums">
          {priceWords(trip, thing) || 'No price yet'}
          {!!price?.amount && (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              for {plural(now.party, 'person', 'people')}
            </span>
          )}
        </p>
        <ul className="space-y-0.5">
          {thing.rules?.map((rule) => (
            <li key={rule.label}>
              <span className="text-muted-foreground">{rule.label}:</span> {workRule(trip, rule).words}{' '}
              {!!rule.amount && (
                <Badge tone={rule.basis === 'estimate' ? 'warning' : 'success'}>
                  {rule.basis === 'estimate' ? 'Estimate' : 'Price seen'}
                </Badge>
              )}
            </li>
          ))}
        </ul>
        {thing.checked && <p className="text-muted-foreground">Looked up {shortDate(thing.checked)}</p>}
      </section>

      <section className="space-y-2">
        <h4 className="text-sm font-semibold">Which day</h4>
        {days.length ? (
          <ul className="divide-y rounded-lg border text-xs">
            {days.map((choice) => (
              <DayRow key={choice.day} {...{ trip, now, choice, edit }} moving={!!here} />
            ))}
          </ul>
        ) : (
          <p className="text-xs text-muted-foreground">It fits on no day of this trip.</p>
        )}
        {!!shut.length && (
          <DisclosureCard title={`${plural(shut.length, 'day')} it cannot go on`}>
            <ul className="space-y-2">
              {shut.map(({ day, problems: why }) => (
                <li key={day} data-testid={`choice-${day + 1}`} className="flex gap-3 leading-5">
                  <span className="w-20 shrink-0 font-medium">{dayWords(now.days[day])}</span>
                  <span className="min-w-0 flex-1 text-muted-foreground">{why.join(' ')}</span>
                </li>
              ))}
            </ul>
          </DisclosureCard>
        )}
        {here && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => void edit((t) => placeThings(t, { [thing.id]: null }, YOU))}
          >
            <X aria-hidden /> Take it off the plan
          </Button>
        )}
      </section>

      <dl className="grid gap-x-6 gap-y-3 text-xs md:grid-cols-2">
        {facts.map(([label, value]) => (
          <div key={label} className={cn(value.length > 160 && 'md:col-span-2')}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="leading-5">{value}</dd>
          </div>
        ))}
      </dl>
      {thing.note && <p className="text-xs leading-5">{thing.note}</p>}
      {!!thing.findings?.length && (
        <section className="space-y-2">
          <h4 className="text-sm font-semibold">Good to know</h4>
          <FindingList findings={thing.findings} first={5} />
        </section>
      )}
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <VoteButtons {...{ trip, edit }} about={`thing/${thing.id}`} title={thing.title} />
        {at && <PlaceLinks place={{ name: thing.title, at, area: thing.areas?.[0], category: thing.category }} />}
        {!!thing.links?.length && <ExternalLinks links={thing.links} />}
      </div>
      {trip.work.things.some(({ id }) => id === thing.id) && (
        <ConfirmRemoveButton
          label={`Remove ${thing.title}`}
          question="Remove this from the list?"
          detail="It comes off its day too."
          onConfirm={() => void edit((t) => removeThing(t, thing.id, YOU)).then(() => onThing(null))}
        />
      )}
    </article>
  )
}
