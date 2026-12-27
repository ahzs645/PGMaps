/** Everything seen in the photos that the map lacks or has wrong, to work through one by one. */
import { useMemo } from 'react'
import { ListTodo } from 'lucide-react'
import { ConfirmRemoveButton } from '@/components/ui/confirm-remove'
import { SelectField } from '@/components/ui/form-field'
import { SearchInput, SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { Dot } from './Dot'
import { levelName } from './library'
import {
  filteredThings,
  isToDo,
  kinds,
  stateColours,
  thingName,
  thingStates,
  type Thing,
  type ThingFilter,
  type ThingKind,
  type ThingState,
} from './things'

const count = (things: readonly Thing[], of: (thing: Thing) => string) => {
  const counted = new Map<string, number>()
  for (const thing of things) counted.set(of(thing), (counted.get(of(thing)) ?? 0) + 1)
  return counted
}

export function ToDoList({
  things,
  shown,
  filter,
  urls,
  last,
  onFilter,
  onChoose,
  onRemoveAll,
}: {
  things: readonly Thing[]
  /** Those that pass the filter. */
  shown: readonly Thing[]
  filter: ThingFilter
  urls: ReadonlyMap<string, string>
  /** The one that was open, to come back to. */
  last: string
  onFilter: (filter: ThingFilter) => void
  onChoose: (id: string) => void
  onRemoveAll: () => void
}) {
  const ofState = useMemo(() => filteredThings(things, { ...filter, kind: '' }), [things, filter])
  const byKind = useMemo(() => count(ofState, ({ kind }) => kind), [ofState])
  const byState = useMemo(() => count(things, ({ state }) => state), [things])
  if (!things.length)
    return (
      <SidebarSection title="Nothing on the list yet" className="space-y-1 text-sm">
        <p>Open a photo and choose “Something is missing here” for each thing the map does not have.</p>
        <p>A list made by a script can be added too.</p>
      </SidebarSection>
    )
  return (
    <>
      <SidebarSection className="space-y-2">
        <SearchInput
          icon
          aria-label="Search the list"
          placeholder="Search the list"
          value={filter.text}
          onChange={(event) => onFilter({ ...filter, text: event.target.value })}
          onClear={() => onFilter({ ...filter, text: '' })}
        />
        <div className="grid grid-cols-2 gap-2">
          <SelectField
            label="Kind"
            value={filter.kind}
            onChange={(event) => onFilter({ ...filter, kind: event.target.value })}
          >
            <option value="">All</option>
            {(Object.keys(kinds) as ThingKind[])
              .filter((kind) => byKind.has(kind) || kind === filter.kind)
              .map((kind) => (
                <option key={kind} value={kind}>
                  {kinds[kind]} ({byKind.get(kind) ?? 0})
                </option>
              ))}
          </SelectField>
          <SelectField
            label="Show"
            value={filter.state}
            onChange={(event) => onFilter({ ...filter, state: event.target.value })}
          >
            <option value="todo">Left to do ({things.filter(isToDo).length})</option>
            {(Object.keys(thingStates) as ThingState[])
              .filter((state) => byState.has(state))
              .map((state) => (
                <option key={state} value={state}>
                  {thingStates[state]} ({byState.get(state)})
                </option>
              ))}
            <option value="">All ({things.length})</option>
          </SelectField>
        </div>
      </SidebarSection>
      <SidebarSection title={`To do · ${shown.length}`} icon={ListTodo}>
        <div className="-mx-3">
          <VirtualResultList
            items={shown}
            getKey={({ id }) => id}
            estimateSize={68}
            label="Things seen in the photos"
            revealKey={last || null}
          >
            {(thing) => {
              const url = thing.photos.map((id) => urls.get(id)).find(Boolean)
              return (
                <ResultRow
                  title={<span className="line-clamp-2 whitespace-normal">{thingName(thing)}</span>}
                  subtitle={[
                    thing.title && kinds[thing.kind],
                    thing.level && thing.level !== 'outdoors' && levelName(thing.level),
                    thing.photos.length === 1 ? '1 photo' : `${thing.photos.length} photos`,
                    !thing.at && !thing.line && 'no place yet',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  meta={
                    <span className="inline-flex items-center gap-1">
                      <Dot colour={stateColours[thing.state]} /> {thingStates[thing.state]}
                    </span>
                  }
                  leading={
                    url ? (
                      <img src={url} alt="" loading="lazy" className="h-12 w-16 rounded object-cover" />
                    ) : (
                      <span className="block h-12 w-16 rounded bg-muted" />
                    )
                  }
                  onClick={() => onChoose(thing.id)}
                />
              )
            }}
          </VirtualResultList>
        </div>
        {!shown.length && (
          <TextButton onClick={() => onFilter({ text: '', kind: '', state: '' })}>Show the whole list</TextButton>
        )}
      </SidebarSection>
      <SidebarSection>
        <ConfirmRemoveButton
          label="Remove the whole to-do list from this browser"
          question={`Remove all ${things.length} things?`}
          detail="The photos stay. Save the library first to keep the list."
          onConfirm={onRemoveAll}
        >
          Remove the list
        </ConfirmRemoveButton>
      </SidebarSection>
    </>
  )
}
