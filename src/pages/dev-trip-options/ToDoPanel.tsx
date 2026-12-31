/** What the trip is for, city by city: every place its days go to and what is starred, without the hours. */
import { ArrowLeft, CalendarDays, CalendarPlus, ListChecks } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { TripOptions } from '@/lib/tripOptions/model'
import { tripPlaces } from '@/lib/tripOptions/places'
import type { ResolvedTrip } from '@/lib/tripOptions/resolve'
import { tripThings } from '@/lib/tripOptions/things'
import { daysWords, toDoGroups, type ToDo } from '@/lib/tripOptions/toDo'
import { dayColour } from '@/lib/trips/model'
import { AreaSelect, ModeSwitch, type Mode } from './AreaSelect'
import { PlaceFacts } from './PlacesPanel'
import { MarkButton, usePicked } from './Pointing'
import { areaMark, placeMark, type Mark } from './marks'
import { plural } from './shared'

const markOf = ({ id, place, title, at }: ToDo): Mark | undefined => at && placeMark(place ?? id, { name: title, at })

export function ToDoPanel({
  trip,
  now,
  items: all,
  area,
  onArea,
  onMode,
  onBack,
  stayIn,
  onDay,
  onThing,
  onThings,
  onTravel,
}: {
  trip: TripOptions
  now: ResolvedTrip
  items: ToDo[]
  /** The one city that is listed, or all of them. */
  area?: string
  onArea: (area: string) => void
  onMode: (mode: Mode) => void
  /** To the rest of the page: the decisions, the bookings and the days. */
  onBack: () => void
  /** Where the trip sleeps in an area, by its place. */
  stayIn: (area: string | undefined) => string | undefined
  onDay: (day: number) => void
  onThing: (id: string) => void
  onThings: () => void
  onTravel: (from: string, to?: string) => void
}) {
  const [by, setBy] = useState<'area' | 'kind'>('area')
  const items = all.filter((item) => !area || item.area === area)
  const groups = toDoGroups(trip, items, by)
  const picked = usePicked()?.mark.key
  const wanted = items.filter(({ days }) => !days.length).length
  const more = tripThings(trip).length
  return (
    <SidebarSection
      title={
        <span className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="icon-xs"
            className="-ml-1.5"
            aria-label="Plan the trip"
            title="Plan the trip"
            onClick={onBack}
          >
            <ArrowLeft />
          </Button>
          What we’ll do
        </span>
      }
      subtitle={
        items.length
          ? `${plural(items.length, 'thing')}${wanted ? `, ${wanted} without a day yet` : ''}`
          : 'Nothing yet. Star a place, or put something on a day.'
      }
      actions={<ModeSwitch mode="plan" onMode={onMode} />}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <AreaSelect trip={trip} items={all} area={area} onArea={onArea} what="thing" />
          </div>
          <SegmentedControl
            size="sm"
            label="Group by"
            value={by}
            onChange={setBy}
            options={[
              { value: 'area', label: 'City' },
              { value: 'kind', label: 'Kind' },
            ]}
          />
        </div>
        {groups.map(({ name, heading, items: inside }, index) => (
          <section key={name} aria-label={name} data-testid="to-do-group">
            {heading && heading !== groups[index - 1]?.heading && (
              <h3 className="pb-1 text-xs font-semibold text-muted-foreground">{heading}</h3>
            )}
            <MarkButton
              mark={areaMark(
                name,
                inside.flatMap(({ at }) => (at ? [at] : [])),
              )}
              className="-mx-2 flex w-[calc(100%+1rem)] items-baseline justify-between gap-3 px-2 py-1"
            >
              <span className="text-sm font-semibold">{name}</span>
              <span className="text-xs text-muted-foreground">{daysWords(inside.flatMap(({ days }) => days))}</span>
            </MarkButton>
            <ul className="-mx-2 text-xs">
              {inside.map((item) => {
                const mark = markOf(item)
                const open = !!mark && picked === mark.key
                return (
                  <li key={item.id}>
                    <div className="flex items-center gap-1 pr-2">
                      <MarkButton
                        mark={mark}
                        className="min-w-0 flex-1 px-2 py-1.5 touch:py-3"
                        data-testid={`to-do-${item.place ?? item.thing}`}
                      >
                        <span className="font-medium">{item.title}</span>{' '}
                        {by === 'area' ? (
                          item.kind !== 'Sight' && <span className="text-muted-foreground">{item.kind}</span>
                        ) : (
                          <span className="text-muted-foreground">{item.area}</span>
                        )}
                      </MarkButton>
                      {item.days.map((day) => (
                        <button
                          key={day}
                          type="button"
                          title={`Open day ${day + 1}`}
                          aria-label={`${item.title}: open day ${day + 1}`}
                          className="flex size-5 shrink-0 items-center justify-center rounded-full text-2xs font-semibold text-white hover:opacity-80 touch:size-8"
                          style={{ backgroundColor: dayColour(day) }}
                          onClick={() => onDay(day)}
                        >
                          {day + 1}
                        </button>
                      ))}
                      {!item.days.length && (
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={!item.thing}
                          onClick={() => item.thing && onThing(item.thing)}
                        >
                          {item.thing ? 'Pick a day' : 'No day yet'}
                        </Button>
                      )}
                    </div>
                    {open && <Opened {...{ trip, now, item, stayIn, onDay, onThing, onTravel }} />}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={onThings}>
            <CalendarPlus aria-hidden /> {more ? `All ${more} ideas` : 'Add something'}
          </Button>
        </div>
      </div>
    </SidebarSection>
  )
}

/** The open one: what to do there, its days, and the ways to it. */
function Opened({
  trip,
  now,
  item: { place, thing, area, words, days },
  stayIn,
  onDay,
  onThing,
  onTravel,
}: {
  item: ToDo
} & Pick<Parameters<typeof ToDoPanel>[0], 'trip' | 'now' | 'stayIn' | 'onDay' | 'onThing' | 'onTravel'>) {
  const known = place ? tripPlaces(trip)[place] : undefined
  return (
    <div className="space-y-1 pb-2">
      {words && <p className="px-2 pt-1 leading-5 text-muted-foreground first-letter:uppercase">{words}</p>}
      {place && known ? (
        <PlaceFacts
          {...{ trip, now, onTravel, onDay }}
          className="pl-2"
          place={{ ...known, id: place }}
          stay={stayIn(area)}
        />
      ) : (
        <div className="flex flex-wrap gap-1.5 px-2">
          {days.map((day) => (
            <Button key={day} size="xs" variant="outline" onClick={() => onDay(day)}>
              <CalendarDays aria-hidden /> Day {day + 1}
            </Button>
          ))}
        </div>
      )}
      {thing && (
        <Button size="xs" variant="ghost" className="ml-1" onClick={() => onThing(thing)}>
          <ListChecks aria-hidden /> Prices, hours and other days
        </Button>
      )}
    </div>
  )
}
