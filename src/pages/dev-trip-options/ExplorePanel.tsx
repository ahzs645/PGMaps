/** All there is in an area by what it is, without the days: the trip's own places, and with them those near by. */
import { ArrowLeft, BookOpen, ListChecks, Star, ThumbsUp } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { ChipRow } from '@/components/ui/chip-row'
import { CheckboxField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { SegmentedControl } from '@/components/ui/segmented-control'
import type { NearbyPlace } from '@/lib/osm/places'
import { wantPlace } from '@/lib/tripOptions/edits'
import type { Found } from '@/lib/tripOptions/explore'
import type { TripOptions } from '@/lib/tripOptions/model'
import type { ResolvedTrip } from '@/lib/tripOptions/resolve'
import { cn } from '@/lib/utils'
import { AreaSelect, ModeSwitch, type Mode } from './AreaSelect'
import { EntryPhoto } from './EntryPhoto'
import { NearbyDot } from './MapPin'
import { placeMark } from './marks'
import { PlaceFacts } from './PlacesPanel'
import { MarkButton, usePicked } from './Pointing'
import { PlaceLinks, YOU, plural, type Edit } from './shared'
import { VoteButtons } from './Votes'

const FEW = 8

export interface NearBy {
  on: boolean
  set: (on: boolean) => void
  /** Those of the area that is open, the best known first. */
  places: NearbyPlace[]
  open: (place: NearbyPlace) => void
  /** What the map knows of a place that the trip has, by its id in `found`. */
  same: ReadonlyMap<string, NearbyPlace>
}

/** Everything, only what a day goes to, or only what no day goes to. */
export type Shown = 'all' | 'planned' | 'open'

export function ExplorePanel({
  trip,
  now,
  found,
  area,
  onArea,
  colours,
  hidden,
  onHidden,
  planned,
  shown,
  onShown,
  nearBy,
  stayIn,
  onMode,
  onVoting,
  onBack,
  onDay,
  onThing,
  onGuide,
  onTravel,
  edit,
}: {
  trip: TripOptions
  now: ResolvedTrip
  found: Found[]
  area: string | undefined
  onArea: (area: string) => void
  colours: ReadonlyMap<string, string>
  hidden: ReadonlySet<string>
  onHidden: (hidden: ReadonlySet<string>) => void
  /** The ids of those a day goes to. */
  planned: ReadonlySet<string>
  shown: Shown
  onShown: (shown: Shown) => void
  nearBy: NearBy
  stayIn: (area: string | undefined) => string | undefined
  onMode: (mode: Mode) => void
  /** Who votes, and sending votes on. */
  onVoting: () => void
  onBack: () => void
  onDay: (day: number) => void
  onThing: (id: string) => void
  onGuide: (id: string) => void
  onTravel: (from: string, to?: string) => void
  edit: Edit
}) {
  const [all, setAll] = useState<string | null>(null)
  const picked = usePicked()?.mark.key
  const [wellKnown, setWellKnown] = useState(FEW)
  const inArea = found.filter((item) => !area || item.area === area)
  const here = inArea.filter(({ id }) => shown === 'all' || planned.has(id) === (shown === 'planned'))
  const near = useMemo(() => nearBy.places.filter(({ category }) => !hidden.has(category)), [nearBy.places, hidden])
  const nearCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { category } of nearBy.places) counts.set(category, (counts.get(category) ?? 0) + 1)
    return counts
  }, [nearBy.places])
  const own = new Map<string, Found[]>()
  for (const item of here) own.set(item.category, [...(own.get(item.category) ?? []), item])
  const categories = [...colours].flatMap(([name, colour]) => {
    const count = (own.get(name)?.length ?? 0) + (nearCounts.get(name) ?? 0)
    return count || hidden.has(name) ? [{ name, colour, count }] : []
  })
  const toggle = (name: string) => {
    const next = new Set(hidden)
    if (!next.delete(name)) next.add(name)
    onHidden(next)
  }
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
          Explore
        </span>
      }
      subtitle={`${plural(here.length, 'place')} of the trip${{ all: ', planned or not', planned: ' on a day', open: ' on no day yet' }[shown]}`}
      actions={<ModeSwitch mode="explore" onMode={onMode} />}
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <AreaSelect trip={trip} items={found} area={area} onArea={onArea} what="place" />
          </div>
          <Button
            size="icon-sm"
            variant="outline"
            aria-label="Who votes, and sending votes"
            title="Who votes, and sending votes"
            onClick={onVoting}
          >
            <ThumbsUp />
          </Button>
        </div>
        <SegmentedControl
          size="sm"
          label="Planned or not"
          className="w-full"
          value={shown}
          onChange={onShown}
          options={[
            { value: 'all', label: 'All' },
            { value: 'planned', label: 'Planned' },
            { value: 'open', label: 'Not planned' },
          ]}
        />
        <ChipRow label="Categories">
          {categories.map(({ name, colour, count }) => (
            <Button
              key={name}
              size="xs"
              variant="outline"
              aria-pressed={!hidden.has(name)}
              className={cn('rounded-full', hidden.has(name) && 'border-dashed text-muted-foreground')}
              onClick={() => toggle(name)}
            >
              <span
                className="size-2.5 rounded-full border-2"
                style={{ borderColor: colour, backgroundColor: hidden.has(name) ? 'transparent' : colour }}
                aria-hidden
              />
              {name} <span className="font-normal text-muted-foreground">{count}</span>
            </Button>
          ))}
        </ChipRow>
        {shown !== 'planned' && (
          <CheckboxField
            label={
              <span className="inline-flex items-center gap-1.5">
                <NearbyDot /> Places near by, not in the trip
              </span>
            }
            description="The best known first. Zoom in for the rest."
            checked={nearBy.on}
            onCheckedChange={nearBy.set}
          />
        )}
        {!here.length && (
          <p className="text-xs text-muted-foreground">
            {shown === 'planned' ? 'No day goes anywhere here yet.' : 'A day goes to everything the trip has here.'}
          </p>
        )}
        {[...own].map(([name, items]) => {
          if (hidden.has(name)) return null
          const open = items.findIndex(
            (item) => picked === placeMark(item.place ?? item.id, { name: '', at: item.at }).key,
          )
          const listed = all === name || open >= FEW ? items : items.slice(0, FEW)
          return (
            <section key={name} aria-label={name} data-testid="explore-group">
              <h3 className="text-sm font-semibold">{name}</h3>
              <ul className="-mx-2 text-xs">
                {listed.map((item, index) => {
                  const { id, title, at, place, thing, guide, words } = item
                  const wanted = !!place && trip.work.wants.includes(place)
                  return (
                    <li key={id}>
                      <div className="flex items-center gap-1 pr-2">
                        <MarkButton
                          mark={placeMark(place ?? id, { name: title, at })}
                          className="min-w-0 flex-1 px-2 py-1.5 touch:py-3"
                          data-testid={`explore-${place ?? thing ?? title}`}
                        >
                          <span className="font-medium">{title}</span>{' '}
                          {!area && <span className="text-muted-foreground">{item.area}</span>}
                        </MarkButton>
                        {place && (
                          <Button
                            size="icon-xs"
                            variant="ghost"
                            aria-pressed={wanted}
                            aria-label={`Want to go to ${title}`}
                            title={wanted ? 'We want to go' : 'Add to what we’ll do'}
                            onClick={() => void edit((t) => wantPlace(t, place, !wanted, YOU))}
                          >
                            <Star className={cn(wanted && 'fill-warning text-warning')} />
                          </Button>
                        )}
                      </div>
                      {index === open && (
                        <div className="space-y-1 pb-2">
                          {nearBy.same.get(id)?.entry && (
                            <div className="px-2 pt-1">
                              <EntryPhoto key={id} entry={nearBy.same.get(id)?.entry} name={title} />
                            </div>
                          )}
                          {words && <p className="px-2 pt-1 leading-5 text-muted-foreground">{words}</p>}
                          {place && (
                            <PlaceFacts
                              {...{ trip, now, onTravel, onDay }}
                              className="pl-2"
                              place={{ id: place }}
                              stay={stayIn(item.area)}
                            />
                          )}
                          {!place && (
                            <div className="px-2">
                              <PlaceLinks place={{ ...item, name: title }} />
                            </div>
                          )}
                          {(place || thing) && (
                            <div className="px-0.5">
                              <VoteButtons
                                {...{ trip, title, edit }}
                                about={place ? `place/${place}` : `thing/${thing!}`}
                              />
                            </div>
                          )}
                          {thing && (
                            <Button size="xs" variant="ghost" className="ml-1" onClick={() => onThing(thing)}>
                              <ListChecks aria-hidden /> Prices, hours and days
                            </Button>
                          )}
                          {guide && (
                            <Button size="xs" variant="ghost" className="ml-1" onClick={() => onGuide(guide)}>
                              <BookOpen aria-hidden /> Read the guide
                            </Button>
                          )}
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
              {listed.length < items.length && (
                <Button size="xs" variant="ghost" onClick={() => setAll(name)}>
                  Show {items.length - listed.length} more
                </Button>
              )}
            </section>
          )
        })}
        {!!near.length && (
          <section aria-label="Well known, not in the trip" data-testid="explore-near">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <NearbyDot /> Well known, not in the trip
            </h3>
            <ul className="-mx-2 text-xs">
              {near.slice(0, wellKnown).map((place) => (
                <li key={place.id}>
                  <button
                    type="button"
                    className="w-full rounded-md px-2 py-1.5 text-left hover:bg-muted touch:py-3"
                    onClick={() => nearBy.open(place)}
                  >
                    <span className="font-medium">{place.name}</span>{' '}
                    <span className="text-muted-foreground">{place.category}</span>
                  </button>
                </li>
              ))}
            </ul>
            {near.length > wellKnown && (
              <Button size="xs" variant="ghost" onClick={() => setWellKnown(wellKnown + 20)}>
                Show more
              </Button>
            )}
          </section>
        )}
      </div>
    </SidebarSection>
  )
}
