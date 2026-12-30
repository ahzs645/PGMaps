import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useHref } from 'react-router-dom'
import { ArrowLeft, Building2, ChevronRight, Link2, MapPin, Pencil, Route, UserRound, Users, X } from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { CopyButton } from '@/components/ui/copy-button'
import { DisclosureRow } from '@/components/ui/disclosure'
import { InlineAlert, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ListState, ResultRow } from '@/components/ui/result-list'
import { ExternalLink, TextButton } from '@/components/ui/text-button'
import { floorName } from './campus'
import { indoors } from './campusJourney'
import { libraryPlaces } from './studyRooms'
import { isFacility, levels } from './facilityRoutes'
import { HoursCard, OpenNow } from './HoursLine'
import { LibraryHours } from './LibraryHours'
import { readableHours } from './hoursText'
import {
  groupKinds,
  officeKey,
  officeName,
  officeRef,
  placeNumber,
  profileUrl,
  type GroupKind,
  type OfficeEntry,
  type OfficeGroup,
  type OfficePlace,
  type OfficeRef,
  type Offices,
} from './offices'
import { INDOOR_PATH } from './path'
import { placeIcons } from './placeIcons'
import { useLogoUrl } from './state/logoPictures'

/** The name beside it says whose it is. A `-mark` file is the logo's own symbol, for where its words are too small. */
export function Logo({
  group,
  small,
  className,
}: {
  group: Pick<OfficeGroup, 'logo'>
  small?: boolean
  className: string
}) {
  const url = useLogoUrl()(group.logo, small ? 'lists' : 'page')
  return url ? (
    <img src={url} alt="" loading="lazy" className={'rounded border bg-white object-contain ' + className} />
  ) : null
}

export function where(place?: OfficePlace) {
  if (!place) return undefined
  if (isFacility(place)) return levels[place.level]
  return 'number' in place || indoors(place) ? floorName(place.floor) : undefined
}
const roomsOf = (entry: OfficeEntry) => entry.group?.rooms?.map((r) => r.room) ?? entry.person?.rooms ?? []

/** "06-350, 06-352" for rooms that are one place. */
const numbers = (rooms: readonly OfficePlace[]) => rooms.map(placeNumber).join(', ')

function EntryIcon({ entry: { group, person } }: { entry: OfficeEntry }) {
  const Icon = person ? UserRound : group.icon ? placeIcons[group.icon].icon : Building2
  return (
    <span className="grid size-8 shrink-0 place-items-center text-muted-foreground">
      {group?.logo ? <Logo group={group} small className="size-8" /> : <Icon className="size-4" />}
    </span>
  )
}

const entryTitle = (entry: OfficeEntry) =>
  entry.group?.short ? entry.group.short + ' · ' + entry.group.name : officeName(entry)

export function OfficeRow({
  entry,
  here = false,
  rooms: together,
  note,
  trailing,
  onOpen,
}: {
  entry: OfficeEntry
  /** Under its own room's number, which then needs no repeating. */
  here?: boolean
  /** The rooms it has as one place, where they are more than the one above. */
  rooms?: string
  /** What the editor says of it. */
  note?: string
  /** In place of its room's number. */
  trailing?: ReactNode
  onOpen: (entry: OfficeEntry) => void
}) {
  const { group, person } = entry
  const rooms = here ? [] : roomsOf(entry)
  const front = group?.together ? group.front : undefined
  const listed = front
    ? !here && front
    : group?.together
      ? rooms.join(', ')
      : [rooms[0], rooms.length > 1 && '+' + (rooms.length - 1)].filter(Boolean).join(' ')
  const elsewhere = group ? group.place : (person.campus ?? person.office)
  return (
    <ResultRow
      leading={<EntryIcon entry={entry} />}
      title={entryTitle(entry)}
      subtitle={
        front && !here
          ? 'Includes ' + rooms.filter((room) => room !== front).join(', ')
          : ((group ? groupKinds[group.kind] : person.titles[0]) ?? 'UNBC')
      }
      meta={note ?? (!here && !rooms.length && elsewhere ? elsewhere : undefined)}
      trailing={trailing ?? together ?? (listed || undefined)}
      onClick={() => onOpen(entry)}
    />
  )
}

/**
 * The place selected on the map, with whoever is there. One office or person takes the card's
 * title; several are listed under the room's number.
 */
export function PlaceCard({
  room,
  floor,
  detail,
  icon,
  combined,
  entries,
  clearLabel,
  share,
  onOpen,
  onClear,
}: {
  room: string
  floor: string
  detail: ReactNode
  /** In place of the pin. */
  icon?: ReactNode
  /** The office here whose rooms are one place. */
  combined?: ReturnType<Offices['combined']>
  entries: OfficeEntry[]
  clearLabel: string
  /** Its link and code. */
  share?: ReactNode
  /** Left out while choosing the ends of a route, when leaving would lose it. */
  onOpen?: (entry: OfficeEntry) => void
  onClear: () => void
}) {
  const [only, more] = entries
  const single = only && !more ? only : undefined
  const hours = readableHours(single?.group?.hours)
  const shown = (single && combined && !combined.group.front ? numbers(combined.rooms) : room) + ' · ' + floor
  const others = combined?.group.front ? combined.rooms.filter((other) => placeNumber(other) !== room) : []
  const label = (
    <>
      {single ? <EntryIcon entry={single} /> : (icon ?? <MapPin className="size-4 shrink-0 text-primary" />)}
      <span className="min-w-0 flex-1 text-sm">
        {single && <span className="block font-semibold">{entryTitle(single)}</span>}
        <span className={single ? 'block text-xs font-medium' : 'block font-semibold'}>{shown}</span>
        <span className="block text-xs text-muted-foreground">
          {detail}
          {others.length > 0 && (detail ? ' · ' : '') + 'Includes ' + numbers(others)}
        </span>
        {hours && <OpenNow hours={hours} />}
      </span>
    </>
  )
  return (
    <div className="overflow-hidden rounded-lg border bg-muted">
      <div className="flex items-center gap-1 pr-2">
        {single && onOpen ? (
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-2 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            onClick={() => onOpen(single)}
          >
            {label}
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-2 p-2">{label}</div>
        )}
        <Button size="icon-xs" variant="ghost" aria-label={clearLabel} onClick={onClear}>
          <X />
        </Button>
      </div>
      {more && onOpen && (
        <div role="group" aria-label={'Offices and people at ' + room} className="border-t bg-background">
          {entries.map((entry) => (
            <OfficeRow
              key={officeKey(entry)}
              here
              rooms={
                entry.group === combined?.group && combined && !combined.group.front
                  ? numbers(combined.rooms)
                  : undefined
              }
              entry={entry}
              onOpen={onOpen}
            />
          ))}
        </div>
      )}
      {share}
    </div>
  )
}

/** Everyone and everything published at a room that something else on the page already names. */
export function OfficesHere({
  offices,
  place,
  onOpen,
}: {
  offices?: Offices
  place?: OfficePlace
  onOpen: (entry: OfficeEntry) => void
}) {
  const here = offices && place ? offices.at(place) : []
  if (!here.length) return null
  return (
    <div role="group" aria-label={'Offices and people at ' + placeNumber(place!)} className="rounded-lg border">
      {here.map((entry) => (
        <OfficeRow key={officeKey(entry)} entry={entry} onOpen={onOpen} />
      ))}
    </div>
  )
}

function People({ entries, onOpen }: { entries: OfficeEntry[]; onOpen: (entry: OfficeEntry) => void }) {
  const [all, setAll] = useState(false)
  const shown = all ? entries : entries.slice(0, 12)
  return (
    <>
      <div className="-mx-3">
        {shown.map((entry) => (
          <OfficeRow key={officeKey(entry)} entry={entry} onOpen={onOpen} />
        ))}
      </div>
      {shown.length < entries.length && (
        <TextButton onClick={() => setAll(true)}>Show all {entries.length} people</TextButton>
      )}
    </>
  )
}

type Actions = {
  onOpen: (ref?: OfficeRef) => void
  /** Given while the offices are being edited. People come from UNBC's own profiles. */
  onEdit?: (id: string) => void
  onShow: (place: OfficePlace) => void
  /** To a place that directions know. The map's other rooms have a location only. */
  onDirections: (place: Exclude<OfficePlace, { number: string }>, start?: boolean) => void
}

type RoomFacts = NonNullable<OfficeGroup['rooms']>[number]

function Source({ source }: Pick<Partial<RoomFacts>, 'source'>) {
  if (source === 'drawing') return 'Room from the floor drawing’s own label'
  if (source === 'reported') return 'Not confirmed on a published page'
  return source ? <ExternalLink href={source}>Where this room is published</ExternalLink> : null
}

/** One room, or several that are one place with the main one first. Each keeps its own number and source. */
function Room({
  offices,
  rooms,
  onShow,
  onDirections,
}: { offices: Offices; rooms: (Partial<RoomFacts> & { room: string })[] } & Pick<Actions, 'onShow' | 'onDirections'>) {
  const [{ room, enter }] = rooms
  const place = offices.placeOf(room)
  const through = enter ? offices.placeOf(enter) : place && offices.wayIn(place)
  const target = through ?? place
  const several = rooms.length > 1
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="text-sm font-semibold">
        {[rooms.map((r) => r.room).join(', '), where(place)].filter(Boolean).join(' · ')}
      </div>
      {rooms.map(({ room, what, source }) => (
        <div key={room} className="text-xs text-muted-foreground">
          {several || what ? <div>{[several && room, what].filter(Boolean).join(' · ')}</div> : null}
          <Source source={source} />
        </div>
      ))}
      {place ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => onShow(place)}>
            <MapPin /> Show on map
          </Button>
          {target && !('number' in target) && (
            <>
              <Button size="sm" onClick={() => onDirections(target)}>
                <Route /> Directions{through && placeNumber(through) !== room ? ' to ' + placeNumber(through) : ''}
              </Button>
              <Button size="sm" variant="outline" onClick={() => onDirections(target, true)}>
                Start here
              </Button>
            </>
          )}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">This room is not on the map yet.</p>
      )}
      {place && target && 'number' in target && (
        <p className="text-xs text-muted-foreground">Map location only. Directions unavailable.</p>
      )}
    </div>
  )
}

/** The rooms of an entry as the cards that show them. */
function roomCards(offices: Offices, entry: OfficeEntry): (Partial<RoomFacts> & { room: string })[][] {
  const rooms = entry.group?.rooms ?? entry.person?.rooms.map((room) => ({ room })) ?? []
  const main = offices.mainOf(entry)
  const combined = main && offices.combined(main)
  if (!combined || combined.group !== entry.group) return rooms.map((room) => [room])
  const order = ({ room }: { room: string }) => combined.rooms.indexOf(offices.placeOf(room)!)
  const one = rooms.filter((room) => order(room) >= 0).sort((a, b) => order(a) - order(b))
  return [one, ...rooms.filter((room) => !one.includes(room)).map((room) => [room])]
}

function Detail({
  offices,
  entry,
  onOpen,
  onEdit,
  onShow,
  onDirections,
}: { offices: Offices; entry: OfficeEntry } & Actions) {
  const { group, person } = entry
  const open = (next: OfficeEntry) => onOpen(officeRef(next))
  const parent = group?.parent ? offices.group(group.parent) : undefined
  const places = group ? offices.partsOf(group.id) : []
  const people = group ? offices.peopleIn(group.id) : []
  const belongs = person?.groups.flatMap((id) => offices.group(id) ?? []) ?? []
  const elsewhere = group ? group.place : [person.office, person.campus].filter(Boolean).join(', ')
  const link = useHref(INDOOR_PATH + '?' + new URLSearchParams({ view: 'offices', ...officeRef(entry) }))
  const hours = readableHours(group?.hours)
  return (
    <>
      <SidebarSection>
        <Button size="xs" variant="outline" onClick={() => onOpen()}>
          <ArrowLeft /> All offices and people
        </Button>
      </SidebarSection>
      <SidebarSection className="space-y-3">
        {group && <Logo group={group} className="max-h-20 max-w-48" />}
        <div>
          <h2 className="text-base font-semibold">{officeName(entry)}</h2>
          <p className="text-xs text-muted-foreground">
            {group ? [group.short, groupKinds[group.kind]].filter(Boolean).join(' · ') : person.titles.join(' · ')}
          </p>
          {parent && (
            <TextButton onClick={() => open({ group: parent })}>Part of {parent.short ?? parent.name}</TextButton>
          )}
        </div>
        {hours && <HoursCard hours={hours} />}
        {!hours && group && libraryPlaces[group.id] && <LibraryHours only={libraryPlaces[group.id]} />}
        {roomCards(offices, entry).map((rooms) => (
          <Room key={rooms[0].room} {...{ offices, rooms, onShow, onDirections }} />
        ))}
        {!roomsOf(entry).length && <p className="text-sm">{elsewhere || 'No room is published.'}</p>}
        {group?.note && <p className="text-xs leading-5 text-muted-foreground">{group.note}</p>}
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <ExternalLink href={group?.url ?? profileUrl(person!)}>{group ? 'Website' : 'UNBC profile'}</ExternalLink>
          {group?.phone && <a href={'tel:' + group.phone}>{group.phone}</a>}
          {group?.links
            ?.filter(({ url }) => /^https:/.test(url))
            .map(({ title, url }) => (
              <ExternalLink key={url} href={url}>
                {title || url}
              </ExternalLink>
            ))}
          <CopyButton
            className={buttonVariants({ size: 'xs', variant: 'outline' })}
            text={() => new URL(link, window.location.origin).href}
          >
            <Link2 /> Copy link
          </CopyButton>
          {group && onEdit && (
            <Button size="xs" variant="outline" onClick={() => onEdit(group.id)}>
              <Pencil /> Edit
            </Button>
          )}
        </div>
      </SidebarSection>
      {places.length > 0 && (
        <SidebarSection title="Spaces and services">
          <People entries={places.map((g) => ({ group: g }))} onOpen={open} />
        </SidebarSection>
      )}
      {belongs.length > 0 && (
        <SidebarSection title="Works with">
          <People entries={belongs.map((g) => ({ group: g }))} onOpen={open} />
        </SidebarSection>
      )}
      {people.length > 0 && (
        <SidebarSection title={'People · ' + people.length}>
          <People key={group!.id} entries={people.map((p) => ({ person: p }))} onOpen={open} />
        </SidebarSection>
      )}
    </>
  )
}

/** Search or browse who is where. An entry can be opened by a link: `?view=offices&group=nugss`. */
export function OfficeDirectory({
  offices,
  error,
  retry,
  opened,
  ...actions
}: { offices?: Offices; error?: string; retry: () => void; opened?: OfficeRef } & Actions) {
  const [query, setQuery] = useState('')
  const entry = opened && offices?.find(opened)
  // A link opens before the file has arrived. Show its room once it has.
  const linked = useRef(!!opened)
  const showLinked = useEffectEvent(() => {
    if (!linked.current || !offices) return
    linked.current = false
    const place = entry && offices.mainOf(entry)
    if (place) actions.onShow(place)
  })
  useEffect(() => showLinked(), [offices])
  if (!offices)
    return error ? (
      <SidebarSection>
        <InlineAlert tone="error" title="The offices could not be opened">
          <TextButton onClick={retry}>Retry</TextButton>
        </InlineAlert>
      </SidebarSection>
    ) : (
      <ListState loading loadingLabel="Opening offices and people…" />
    )
  if (entry) return <Detail key={officeKey(entry)} offices={offices} entry={entry} {...actions} />
  const open = (next: OfficeEntry) => actions.onOpen(officeRef(next))
  const found = query.trim() ? offices.search(query, { groups: 20, people: 40 }) : undefined
  return (
    <>
      <SidebarSection title="Offices and people" icon={Users} className="space-y-3">
        {opened && (
          <InlineAlert tone="warning" title="That entry is gone">
            It may have moved or been renamed. Search for it below.
          </InlineAlert>
        )}
        <SearchInput
          icon
          aria-label="Find an office or person"
          placeholder="Name, service, title or room"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onClear={() => setQuery('')}
        />
        {found &&
          (found.length ? (
            <div className="-mx-3">
              {found.map((e) => (
                <OfficeRow key={officeKey(e)} entry={e} onOpen={open} />
              ))}
            </div>
          ) : (
            <p role="status" className="text-xs text-muted-foreground">
              No matches. Try part of a name or what the office does.
            </p>
          ))}
        {!found && (
          <p className="text-xs leading-5 text-muted-foreground">
            {offices.size.groups} offices and groups and {offices.size.people} people from UNBC’s public pages, read{' '}
            {offices.retrieved}. A listed office does not mean someone is in.
          </p>
        )}
      </SidebarSection>
      {!found && (
        <SidebarSection className="space-y-1">
          {(Object.keys(groupKinds) as GroupKind[]).map((kind) => {
            const groups = offices.ofKind(kind)
            return (
              <DisclosureRow
                key={kind}
                title={groupKinds[kind] + ' · ' + groups.length}
                defaultOpen={kind === 'student'}
                className="text-sm"
              >
                <div className="-mx-3">
                  {groups.map((group) => (
                    <OfficeRow key={group.id} entry={{ group }} onOpen={open} />
                  ))}
                </div>
              </DisclosureRow>
            )
          })}
        </SidebarSection>
      )}
      <SidebarSection>
        <p className="text-xs leading-5 text-muted-foreground">
          Names, titles and offices come from UNBC’s public profiles. Logos belong to their organizations and only
          identify them here.
        </p>
      </SidebarSection>
    </>
  )
}
