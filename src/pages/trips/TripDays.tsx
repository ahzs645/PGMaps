/** A trip's days and stops: tick, reorder, move, and edit a stop's details in place. Read-only without `onChange`. */
import { ChevronDown, ChevronRight, MapPinOff, Plus } from 'lucide-react'
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { TextButton } from '@/components/ui/text-button'
import {
  MAX_DAY_STOPS,
  MAX_STOP_NOTE,
  MAX_TITLE_LENGTH,
  MAX_TRIP_DAYS,
  createDay,
  dayColour,
  dayDate,
  type Trip,
  type TripStop,
} from '@/lib/trips/model'
import { cn } from '@/lib/utils'
import { DraftField } from './DraftField'

export type TripEdit = (edit: (trip: Trip) => Trip) => void

const editStop = (trip: Trip, id: string, patch: Partial<TripStop>): Trip => ({
  ...trip,
  days: trip.days.map((day) => ({
    ...day,
    stops: day.stops.map((stop) => (stop.id === id ? { ...stop, ...patch } : stop)),
  })),
})

/** Takes a stop out and puts it at `index` of a day (the end by default); without a day it is removed. */
function placeStop(trip: Trip, id: string, dayId?: string, index = Infinity): Trip {
  const stop = trip.days.flatMap((day) => day.stops).find((candidate) => candidate.id === id)
  if (!stop) return trip
  return {
    ...trip,
    days: trip.days.map((day) => {
      const stops = day.stops.filter((candidate) => candidate.id !== id)
      if (day.id === dayId) stops.splice(index, 0, stop)
      return { ...day, stops }
    }),
  }
}

const longDate = (date: string) =>
  new Date(date + 'T00:00:00Z').toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })

export function TripDays({
  trip,
  only,
  selected,
  onSelect,
  onChange,
  onPlace,
}: {
  trip: Trip
  /** The stops of the area that is looked at. The others are left out, and so are days without any. */
  only?: ReadonlySet<string>
  selected: string | null
  onSelect: (stopId: string | null) => void
  onChange?: TripEdit
  /** Asks for a click on the map to place this stop. */
  onPlace?: (stopId: string) => void
}) {
  const menu = (stop: TripStop, dayIndex: number, index: number, change: TripEdit): ActionMenuItem[] => {
    const day = trip.days[dayIndex]
    const others = trip.days.flatMap((other, i) => (i === dayIndex ? [] : [{ other, i }]))
    return [
      {
        id: 'up',
        label: 'Move up',
        disabled: index === 0,
        onSelect: () => change((t) => placeStop(t, stop.id, day.id, index - 1)),
      },
      {
        id: 'down',
        label: 'Move down',
        disabled: index === day.stops.length - 1,
        onSelect: () => change((t) => placeStop(t, stop.id, day.id, index + 1)),
      },
      ...others.map(({ other, i }) => ({
        id: other.id,
        label: `Move to day ${i + 1}`,
        disabled: other.stops.length >= MAX_DAY_STOPS,
        onSelect: () => change((t) => placeStop(t, stop.id, other.id)),
      })),
      { type: 'separator', id: 'sep' },
      {
        id: 'remove',
        label: 'Remove',
        tone: 'danger',
        onSelect: () => change((t) => placeStop(t, stop.id)),
      },
    ]
  }

  return (
    <div className="space-y-4">
      {trip.days.map((day, dayIndex) => {
        if (only && !day.stops.some(({ id }) => only.has(id))) return null
        const date = dayDate(trip, dayIndex)
        return (
          <section key={day.id} aria-label={`Day ${dayIndex + 1}`}>
            <div className="mb-1 flex items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: dayColour(dayIndex) }} />
              <h3 className="shrink-0 text-sm font-semibold">Day {dayIndex + 1}</h3>
              {date && <span className="shrink-0 text-xs text-muted-foreground">{longDate(date)}</span>}
              {onChange ? (
                <DraftField
                  className={cn(FORM_INPUT_CLASS, 'min-w-0 flex-1 py-1 text-xs')}
                  aria-label={`Title of day ${dayIndex + 1}`}
                  placeholder="Title"
                  maxLength={MAX_TITLE_LENGTH}
                  value={day.title}
                  onCommit={(title) =>
                    onChange((t) => ({ ...t, days: t.days.map((d) => (d.id === day.id ? { ...d, title } : d)) }))
                  }
                />
              ) : (
                <span className="min-w-0 flex-1 truncate text-xs">{day.title}</span>
              )}
              {onChange && !day.stops.length && trip.days.length > 1 && (
                <TextButton
                  tone="muted"
                  aria-label={`Remove day ${dayIndex + 1}`}
                  onClick={() => onChange((t) => ({ ...t, days: t.days.filter((d) => d.id !== day.id) }))}
                >
                  Remove
                </TextButton>
              )}
            </div>
            {day.stops.length ? (
              <ol className="divide-y overflow-hidden rounded-md border bg-card">
                {day.stops.map((stop, index) => {
                  if (only && !only.has(stop.id)) return null
                  const open = selected === stop.id
                  return (
                    <li key={stop.id} data-testid="trip-stop" className={cn('px-2 py-1.5', open && 'bg-accent/40')}>
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 accent-primary"
                          aria-label={`${stop.name} done`}
                          checked={stop.done}
                          disabled={!onChange}
                          onChange={(event) => {
                            const done = event.target.checked
                            onChange?.((t) => editStop(t, stop.id, { done }))
                          }}
                        />
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm touch:min-h-9"
                          aria-expanded={open}
                          onClick={() => onSelect(open ? null : stop.id)}
                        >
                          <span className={cn('min-w-0 flex-1 truncate', stop.done && 'text-muted-foreground')}>
                            {index + 1}. {stop.name}
                          </span>
                          {!stop.at && (
                            <MapPinOff
                              className="size-3.5 shrink-0 text-muted-foreground"
                              aria-label="Not on the map"
                            />
                          )}
                          {stop.time && (
                            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{stop.time}</span>
                          )}
                          {open ? (
                            <ChevronDown className="size-3.5 shrink-0" aria-hidden />
                          ) : (
                            <ChevronRight className="size-3.5 shrink-0" aria-hidden />
                          )}
                        </button>
                        {onChange && (
                          <ActionMenu
                            label={`Options for ${stop.name}`}
                            items={menu(stop, dayIndex, index, onChange)}
                          />
                        )}
                      </div>
                      {!open && stop.note && <p className="truncate pl-6 text-xs text-muted-foreground">{stop.note}</p>}
                      {open && !onChange && stop.note && (
                        <p className="whitespace-pre-wrap pl-6 text-xs text-muted-foreground">{stop.note}</p>
                      )}
                      {open && onChange && (
                        <div className="grid grid-cols-[1fr_7rem] gap-2 pt-2">
                          <FormField label="Name">
                            <DraftField
                              className={FORM_INPUT_CLASS}
                              maxLength={MAX_TITLE_LENGTH}
                              required
                              value={stop.name}
                              onCommit={(name) => onChange((t) => editStop(t, stop.id, { name }))}
                            />
                          </FormField>
                          <FormField label="Time">
                            <input
                              type="time"
                              className={FORM_INPUT_CLASS}
                              value={stop.time}
                              onChange={(event) => {
                                const time = event.target.value
                                onChange((t) => editStop(t, stop.id, { time }))
                              }}
                            />
                          </FormField>
                          <FormField label="Note" className="col-span-2">
                            <DraftField
                              multiline
                              className={FORM_INPUT_CLASS}
                              maxLength={MAX_STOP_NOTE}
                              value={stop.note}
                              onCommit={(note) => onChange((t) => editStop(t, stop.id, { note }))}
                            />
                          </FormField>
                          {onPlace && (
                            <TextButton className="col-span-2 justify-self-start" onClick={() => onPlace(stop.id)}>
                              {stop.at ? 'Move it on the map' : 'Place it on the map'}
                            </TextButton>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ol>
            ) : (
              <p className="text-xs text-muted-foreground">No stops yet.</p>
            )}
          </section>
        )
      })}
      {onChange && !only && trip.days.length < MAX_TRIP_DAYS && (
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            const day = createDay()
            onChange((t) => ({ ...t, days: [...t.days, day] }))
          }}
        >
          <Plus /> Add a day
        </Button>
      )}
    </div>
  )
}
