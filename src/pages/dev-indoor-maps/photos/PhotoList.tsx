/** The library's photos: what to look for, what the colours show, and the list in the order they were taken. */
import { useMemo } from 'react'
import { Images } from 'lucide-react'
import { SelectField } from '@/components/ui/form-field'
import { LegendItem, SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { LegendList } from '@/components/ui/legend-list'
import { ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { Dot } from './Dot'
import {
  levelName,
  levels,
  sideOf,
  sides,
  stateOf,
  states,
  type LibraryPhoto,
  type PhotoFilter,
  type PhotoState,
} from './library'
import { colouringNames, toggled, type Colouring, type Hidden, type PhotoColours } from './colourings'
import { walkTime, type Walk } from './walks'

const stateOrder = Object.keys(states) as PhotoState[]
const bySide = [
  { value: '', label: 'All' },
  { value: 'outdoors', label: 'Outdoors' },
  { value: 'indoors', label: 'Indoors' },
]

export function PhotoFilters({
  photos,
  walks,
  walk,
  filter,
  colouring,
  colours,
  counted,
  hidden,
  onWalk,
  onFilter,
  onColouring,
  onHidden,
}: {
  photos: readonly LibraryPhoto[]
  walks: readonly Walk[]
  /** The id of the one walk to show, or nothing for all photos. */
  walk: string
  filter: PhotoFilter
  colouring: Colouring
  colours: PhotoColours
  /** The photos that the legend counts: all that pass the filter, hidden or not. */
  counted: readonly LibraryPhoto[]
  hidden: Hidden
  onWalk: (id: string) => void
  onFilter: (filter: PhotoFilter) => void
  onColouring: (colouring: Colouring) => void
  onHidden: (hidden: Hidden) => void
}) {
  const sets = useMemo(() => [...new Set(photos.flatMap(({ set }) => set ?? []))].sort(), [photos])
  const inUse = useMemo(() => {
    const found = new Map<string, number>()
    for (const photo of counted) found.set(colours.of(photo), (found.get(colours.of(photo)) ?? 0) + 1)
    return found
  }, [counted, colours])
  const off = hidden[colouring] ?? []
  const sidesOff = colouring === 'side' ? [] : (hidden.side ?? [])
  const counts = useMemo(() => {
    const counted = new Map<PhotoState, number>()
    for (const photo of photos) counted.set(stateOf(photo), (counted.get(stateOf(photo)) ?? 0) + 1)
    return counted
  }, [photos])
  return (
    <SidebarSection className="space-y-2">
      <SearchInput
        icon
        aria-label="Search photos"
        placeholder="Search photos"
        value={filter.text}
        onChange={(event) => onFilter({ ...filter, text: event.target.value })}
        onClear={() => onFilter({ ...filter, text: '' })}
      />
      <SegmentedControl
        label="Taken"
        options={bySide}
        value={filter.side}
        onChange={(side) => onFilter({ ...filter, side, level: '' })}
      />
      <div className="grid grid-cols-2 gap-2">
        <SelectField
          label="Floor"
          value={filter.level}
          disabled={filter.side === 'outdoors'}
          onChange={(event) => onFilter({ ...filter, level: event.target.value })}
        >
          <option value="">All</option>
          {levels
            .filter((level) => level !== 'outdoors' && photos.some((photo) => photo.level === level))
            .map((level) => (
              <option key={level} value={level}>
                {levelName(level)}
              </option>
            ))}
          {!filter.side && photos.some(({ level }) => !level) && <option value="unknown">Not known</option>}
        </SelectField>
        <SelectField
          label="Place"
          value={filter.state}
          onChange={(event) => onFilter({ ...filter, state: event.target.value })}
        >
          <option value="">All</option>
          {stateOrder
            .filter((state) => counts.has(state))
            .map((state) => (
              <option key={state} value={state}>
                {states[state]} ({counts.get(state)})
              </option>
            ))}
        </SelectField>
      </div>
      <SelectField
        label="Colours show"
        value={colouring}
        onChange={(event) => onColouring(event.target.value as Colouring)}
      >
        {Object.entries(colouringNames).map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </SelectField>
      <div role="group" aria-label="What the map shows. Choose one to hide or show it" className="text-xs">
        <LegendList order="given" className="space-y-0">
          {Object.entries(colours.names)
            .filter(([value]) => inUse.has(value) || off.includes(value))
            .map(([value, name]) => (
              <LegendItem
                key={value}
                color={colours.colours[value]}
                label={name}
                value={(inUse.get(value) ?? 0).toLocaleString()}
                active={!off.includes(value)}
                onClick={() => onHidden(toggled(hidden, colouring, value))}
              />
            ))}
        </LegendList>
        {photos.some(({ pano }) => pano) && (
          <p className="flex items-center gap-1.5 px-1 py-0.5 text-muted-foreground">
            <Dot colour="currentColor" ring /> A ring is a panorama, 360°
          </p>
        )}
        {(off.length > 0 || sidesOff.length > 0) && (
          <p className="flex flex-wrap gap-x-2 px-1 pt-1">
            {sidesOff.length > 0 && (
              <span>Hidden: {sidesOff.map((side) => sides[side as keyof typeof sides].toLowerCase()).join(', ')}</span>
            )}
            <TextButton onClick={() => onHidden({ ...hidden, side: [], [colouring]: [] })}>Show all</TextButton>
          </p>
        )}
      </div>
      {walks.length > 1 && (
        <SelectField label="Walk" value={walk} onChange={(event) => onWalk(event.target.value)}>
          <option value="">All</option>
          {walks.map((one) => (
            <option key={one.id} value={one.id}>
              {walkTime(one)} ({one.photos.length})
            </option>
          ))}
        </SelectField>
      )}
      {sets.length > 1 && (
        <SelectField
          label="Collection"
          value={filter.set}
          onChange={(event) => onFilter({ ...filter, set: event.target.value })}
        >
          <option value="">All</option>
          {sets.map((set) => (
            <option key={set} value={set}>
              {set}
            </option>
          ))}
        </SelectField>
      )}
    </SidebarSection>
  )
}

export function PhotoList({
  shown,
  here,
  urls,
  colouring,
  colours,
  height,
  last,
  alike,
  onChoose,
  onShowAll,
}: {
  shown: readonly LibraryPhoto[]
  /** They are the photos of one spot on the map. */
  here: boolean
  urls: ReadonlyMap<string, string>
  colouring: Colouring
  colours: PhotoColours
  /** How high it was taken, in words, for the colours of that. */
  height: (photo: LibraryPhoto) => string | undefined
  /** The photo that was open, to come back to. */
  last: string
  /** Whether photos alike were found for one without a place. */
  alike: (id: string) => boolean
  onChoose: (id: string) => void
  onShowAll: () => void
}) {
  return (
    <SidebarSection title={`${here ? 'Taken here' : 'Photos'} · ${shown.length}`} icon={Images}>
      {here && <TextButton onClick={onShowAll}>Back to all photos</TextButton>}
      <div className="-mx-3">
        <VirtualResultList
          items={shown}
          getKey={({ id }) => id}
          estimateSize={68}
          label="Photos"
          revealKey={last || null}
        >
          {(photo) => {
            const url = urls.get(photo.id)
            return (
              <ResultRow
                title={<span className="line-clamp-2 whitespace-normal">{photo.title ?? photo.name}</span>}
                subtitle={[
                  photo.building,
                  photo.level && (colouring !== 'side' || photo.level !== 'outdoors') && levelName(photo.level),
                  photo.taken,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                meta={
                  <span className="inline-flex items-center gap-1">
                    <Dot colour={colours.colours[colours.of(photo)]} ring={photo.pano} />
                    {photo.pano && '360° · '}
                    {colouring === 'side' && sides[sideOf(photo)] + ' · '}
                    {height(photo) && height(photo) + ' · '}
                    {!photo.camera && alike(photo.id) ? 'Photos alike found' : states[stateOf(photo)]}
                  </span>
                }
                leading={
                  url ? (
                    <img src={url} alt="" loading="lazy" className="h-12 w-16 rounded object-cover" />
                  ) : (
                    <span className="block h-12 w-16 rounded bg-muted" />
                  )
                }
                onClick={() => onChoose(photo.id)}
              />
            )
          }}
        </VirtualResultList>
      </div>
      {!shown.length && !here && <TextButton onClick={onShowAll}>Show all photos</TextButton>}
    </SidebarSection>
  )
}
