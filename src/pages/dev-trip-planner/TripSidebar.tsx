import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  Loader2,
  Minus,
  PanelLeftClose,
  Plus,
  Ship,
  TriangleAlert,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { MapSidebarShell } from '@/components/ui/map-panels'
import { StyledSelect } from '@/components/ui/styled-select'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { TRIP_QUESTIONS, type TripAnswer } from '@/lib/tripPlanner/questions'
import { RATING_LABELS, routeLabel, VEHICLES, type PlannedRoute, type Vehicle } from '@/lib/tripPlanner/roads'
import { arrivalDates, dayOf, formatDrive, formatKm, tripNights, weekdayOf, type Trip } from '@/lib/tripPlanner/trip'
import { RATING_COLOURS } from './TripRoutes'
import type { PlannedLeg } from './useTripPlan'

export interface TripSidebarProps {
  trip: Trip
  vehicle: Vehicle
  onVehicle: (id: string) => void
  onDate: (date: string) => void
  onToday: () => void
  legs: readonly PlannedLeg[]
  focused: string | null
  onLeg: (key: string | null) => void
  onRoute: (key: string, index: number) => void
  openStop: string | null
  onStop: (id: string | null) => void
  onNights: (id: string, nights: number) => void
  onRemove: (id: string) => void
  onReplay: () => void
  onWhole: () => void
  onReset: () => void
  onSkip: () => void
  solving: boolean
  onCollapse: () => void
  onAsk: (question: string) => TripAnswer
}

/** Seconds since a leg's search began, while it runs. */
function Ticking() {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className="tabular-nums">{seconds} s</span>
}

/** One, two or three chevrons as it gets steeper, so the rating reads without its colour. */
function RatingBadge({ route }: { route: PlannedRoute }) {
  const Icon = route.rating === 'easy' ? ChevronUp : route.rating === 'care' ? ChevronsUp : TriangleAlert
  return (
    <span
      className="flex size-5 shrink-0 items-center justify-center rounded-md text-white"
      style={{ background: RATING_COLOURS[route.rating] }}
      title={RATING_LABELS[route.rating]}
    >
      <Icon className="size-3.5" aria-hidden="true" />
      <span className="sr-only">{RATING_LABELS[route.rating]}</span>
    </span>
  )
}

function LegRow({
  leg,
  open,
  onOpen,
  onRoute,
}: {
  leg: PlannedLeg
  open: boolean
  onOpen: () => void
  onRoute: (index: number) => void
}) {
  const { phase, solved, route } = leg
  const group = useId()
  const routes = solved?.routes ?? []
  const rail = phase === 'done' && route ? RATING_COLOURS[route.rating] : undefined
  const list = open && phase === 'done' && routes.length > 0
  const row = useRef<HTMLDivElement>(null)
  // The list follows the leg being worked out, and stays put once it is found.
  useEffect(() => {
    if (phase === 'searching') row.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [phase])
  return (
    <div ref={row} className="grid scroll-my-16 grid-cols-[3.25rem_1.5rem_minmax(0,1fr)] gap-x-2 px-3">
      <span />
      <span className="flex justify-center py-0.5" aria-hidden="true">
        <span
          className={cn('w-1 rounded-full transition-colors duration-300', !rail && 'bg-border')}
          style={rail ? { background: rail } : undefined}
        />
      </span>
      <div className="min-w-0 py-1">
        {phase === 'done' && route ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onOpen}
            className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-10"
          >
            <RatingBadge route={route} />
            <span className="min-w-0 flex-1 truncate">
              <span className="font-medium text-foreground">{route.via[0] ?? 'Local roads'}</span>
              <span className="tabular-nums">
                {' '}
                · {formatKm(route.metres)} · {formatDrive(route.seconds)}
              </span>
            </span>
            {route.ferry && <Ship className="size-3.5 shrink-0" aria-label="Takes a ferry" />}
            {routes.length > 1 && (
              <span className="shrink-0 tabular-nums" title={`${routes.length} ways to go`}>
                {routes.length} ways
              </span>
            )}
          </button>
        ) : (
          <p className="flex min-h-7 items-center gap-2 text-xs text-muted-foreground" aria-live="off">
            {phase === 'waiting' && 'Waiting'}
            {phase === 'searching' && (
              <>
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                Finding routes <Ticking />
              </>
            )}
            {(phase === 'found' || phase === 'checking') && route && (
              <>
                <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                <span className="truncate tabular-nums">
                  Checking {Math.round(leg.progress * 100)}% · {formatKm(route.metres)} · {formatDrive(route.seconds)}
                </span>
              </>
            )}
            {phase === 'done' && (solved?.problem ?? 'No road between them')}
          </p>
        )}
        {list && (
          <div
            role="radiogroup"
            aria-label={`Ways from ${leg.from.name} to ${leg.to.name}`}
            className="mb-1 mt-1 space-y-1 rounded-lg border border-border bg-card p-1.5 text-xs"
          >
            {routes.map((way, i) => (
              <label
                key={way.key}
                className={cn(
                  'flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring touch:min-h-10',
                  i === leg.chosen && 'bg-secondary',
                )}
              >
                <input
                  type="radio"
                  name={group}
                  checked={i === leg.chosen}
                  onChange={() => onRoute(i)}
                  className="mt-0.5 size-3.5 shrink-0 accent-primary"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">
                    {routeLabel(
                      way,
                      routes.filter((other) => other !== way),
                    )}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatKm(way.metres)} · {formatDrive(way.seconds)}
                    {way.ferry && ' · ferry'}
                  </span>
                </span>
                <RatingBadge route={way} />
              </label>
            ))}
            {route && (
              <p className="px-2 pb-1 pt-0.5 text-muted-foreground">
                {RATING_LABELS[route.rating]}. Steepest kilometre {(route.steepest * 100).toFixed(1)}%, climbing{' '}
                {Math.round(route.climbMetres).toLocaleString('en-CA')} m in all.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function Ask({ onAsk, onLeg }: { onAsk: TripSidebarProps['onAsk']; onLeg: (index: number) => void }) {
  const [question, setQuestion] = useState('')
  const [said, setSaid] = useState<{ question: string; answer: TripAnswer } | null>(null)
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const ask = (words: string) => {
    if (!words.trim()) return
    const answer = onAsk(words)
    setSaid({ question: words, answer })
    setQuestion('')
    if (answer.leg !== undefined) onLeg(answer.leg)
  }
  return (
    <div
      className="shrink-0 border-t border-border p-3"
      onFocus={() => setOpen(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      {said && (
        <div className="mb-2 rounded-lg bg-secondary px-3 py-2 text-xs">
          <p className="text-muted-foreground">{said.question}</p>
          <p role="status" className="mt-0.5">
            {said.answer.text}
          </p>
        </div>
      )}
      {open && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {TRIP_QUESTIONS.map((words) => (
            <button
              key={words}
              type="button"
              onClick={() => ask(words)}
              className="rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch:min-h-10"
            >
              {words}
            </button>
          ))}
        </div>
      )}
      <form
        className="flex items-center gap-1 rounded-lg border border-input bg-background pl-3 pr-1 focus-within:ring-2 focus-within:ring-ring"
        onSubmit={(event) => {
          event.preventDefault()
          ask(question)
          input.current?.focus()
        }}
      >
        <input
          ref={input}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="Ask about this trip"
          aria-label="Ask about this trip"
          className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground"
        />
        <Button type="submit" size="icon-field" variant="ghost" aria-label="Ask" disabled={!question.trim()}>
          <ArrowUp />
        </Button>
      </form>
    </div>
  )
}

export function TripSidebar(props: TripSidebarProps) {
  const { trip, vehicle, legs, focused, openStop, solving } = props
  const dates = arrivalDates(trip)
  const last = dates[dates.length - 1]
  const driven = legs.reduce((sum, { phase, route }) => sum + (phase === 'done' && route ? route.metres : 0), 0)
  const hours = legs.reduce((sum, { phase, route }) => sum + (phase === 'done' && route ? route.seconds : 0), 0)
  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <MapSidebarShell
        className="min-h-0 flex-1 shadow-none"
        back={
          <Button asChild size="icon" variant="ghost" aria-label="Back to the dev library">
            <Link to="/dev">
              <ArrowLeft />
            </Link>
          </Button>
        }
        title={trip.name}
        titleClassName="truncate text-base"
        actions={
          <>
            <ActionMenu
              label="Trip options"
              items={[
                { id: 'replay', label: 'Play the search again', onSelect: props.onReplay },
                { id: 'whole', label: 'Show the whole trip', onSelect: props.onWhole },
                { type: 'separator', id: 'rule' },
                { id: 'reset', label: 'Start over from the example', onSelect: props.onReset },
              ]}
            />
            <Button
              size="icon"
              variant="ghost"
              className="max-md:hidden"
              aria-label="Hide the trip"
              onClick={props.onCollapse}
            >
              <PanelLeftClose />
            </Button>
          </>
        }
      >
        <div className="flex items-center gap-2 px-3 py-3 [&>:first-child]:min-w-0 [&>:first-child]:flex-1">
          <StyledSelect
            aria-label="Vehicle"
            value={vehicle.id}
            onValueChange={props.onVehicle}
            options={VEHICLES.map(({ id, label }) => ({ value: id, label }))}
          />
          <input
            type="date"
            aria-label="First day of the trip"
            value={trip.startDate}
            onChange={(event) => event.target.value && props.onDate(event.target.value)}
            className="w-32 touch:w-40 rounded-md border border-input bg-background px-2 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button size="sm" variant="outline" onClick={props.onToday}>
            Today
          </Button>
        </div>
        <ol className="pb-2">
          {trip.stops.map((stop, i) => {
            const open = openStop === stop.id
            const end = i === trip.stops.length - 1
            const leg = legs[i]
            return (
              <li key={stop.id}>
                <div
                  className={cn(
                    'mx-1 grid grid-cols-[3.25rem_1.5rem_minmax(0,1fr)_auto] items-center gap-x-2 rounded-lg px-2 py-1',
                    open && 'bg-secondary',
                  )}
                >
                  <time dateTime={dates[i]} className="text-xs leading-tight text-muted-foreground">
                    <span className="block">{weekdayOf(dates[i])}</span>
                    <span className="block whitespace-nowrap tabular-nums text-foreground">{dayOf(dates[i])}</span>
                  </time>
                  <span className="flex size-6 items-center justify-center rounded-full bg-foreground text-xs font-semibold tabular-nums text-background">
                    {i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{stop.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{stop.detail}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1 px-2 text-xs text-muted-foreground"
                    aria-expanded={open}
                    aria-label={`${stop.name}, ${stop.nights ? `${stop.nights} nights` : 'no night'}: change`}
                    onClick={() => props.onStop(open ? null : stop.id)}
                  >
                    {i === 0 ? 'Start' : end ? 'End' : stop.nights === 1 ? '1 night' : `${stop.nights} nights`}
                    {open ? <ChevronUp /> : <ChevronDown />}
                  </Button>
                  {open && (
                    <div className="col-span-4 flex items-center justify-between gap-2 pb-1 pt-2 text-xs">
                      <span className="flex items-center gap-1.5">
                        <Button
                          size="icon-xs"
                          variant="outline"
                          aria-label="One night fewer"
                          disabled={stop.nights === 0}
                          onClick={() => props.onNights(stop.id, stop.nights - 1)}
                        >
                          <Minus />
                        </Button>
                        <span className="min-w-14 text-center tabular-nums">
                          {stop.nights === 1 ? '1 night' : `${stop.nights} nights`}
                        </span>
                        <Button
                          size="icon-xs"
                          variant="outline"
                          aria-label="One night more"
                          disabled={stop.nights >= 14}
                          onClick={() => props.onNights(stop.id, stop.nights + 1)}
                        >
                          <Plus />
                        </Button>
                      </span>
                      <TextButton
                        tone="muted"
                        disabled={trip.stops.length <= 2}
                        onClick={() => props.onRemove(stop.id)}
                      >
                        Take off the trip
                      </TextButton>
                    </div>
                  )}
                </div>
                {leg && (
                  <LegRow
                    leg={leg}
                    open={focused === leg.key}
                    onOpen={() => props.onLeg(focused === leg.key ? null : leg.key)}
                    onRoute={(index) => props.onRoute(leg.key, index)}
                  />
                )}
              </li>
            )
          })}
        </ol>
        <div className="mx-3 border-t border-border py-3 text-xs text-muted-foreground">
          <p className="flex justify-between gap-2">
            <span>Trip ends</span>
            <span className="tabular-nums text-foreground">
              {tripNights(trip)} nights · {weekdayOf(last)}, {dayOf(last)}
            </span>
          </p>
          <p className="mt-1 flex justify-between gap-2">
            <span>Driving</span>
            <span className="tabular-nums text-foreground">
              {solving ? (
                <TextButton onClick={props.onSkip}>Skip ahead</TextButton>
              ) : (
                `${formatKm(driven)} · ${formatDrive(hours)}`
              )}
            </span>
          </p>
          <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1" aria-label="Road ratings">
            {(Object.keys(RATING_LABELS) as (keyof typeof RATING_LABELS)[]).map((rating) => (
              <li key={rating} className="flex items-center gap-1.5">
                <span
                  className="h-1 w-4 rounded-full"
                  style={{ background: RATING_COLOURS[rating] }}
                  aria-hidden="true"
                />
                {RATING_LABELS[rating]}
              </li>
            ))}
          </ul>
          <p className="mt-3">
            Times are estimates from the class of road; roads are as mapped in 2018, without one-way streets or
            closures. Check DriveBC before you go, and BC Parks for opening dates.
          </p>
        </div>
      </MapSidebarShell>
      <Ask onAsk={props.onAsk} onLeg={(index) => props.onLeg(legs[index]?.key ?? null)} />
    </div>
  )
}
