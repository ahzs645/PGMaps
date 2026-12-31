import { LocateFixed, Plus, Search, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import type { BuilderLocation } from '../builder'
import { isExactMatch, isPoorMatch, isTownMatch } from '../geocode'
import type { AddressSearch } from '../hooks/useAddressSearch'
import { areaLabel } from '../localGovernments'
import type { GeocodeResult } from '../types'

const SAMPLE = '3333 University Way, Prince George, BC'
const PRECISIONS: Record<string, string> = {
  CIVIC_NUMBER: 'Street address',
  SITE: 'Named site',
  OCCUPANT: 'Named site',
  UNIT: 'Unit',
  INTERSECTION: 'Intersection',
  BLOCK: 'Block of a street',
  STREET: 'Street',
  LOCALITY: 'Community',
  COORDINATE: 'Coordinates',
  RECORDED_SITE: 'Campus, hall or office on record',
}

function Matches({
  typed,
  matches,
  onAccept,
}: {
  typed: string
  matches: GeocodeResult[]
  onAccept: (result: GeocodeResult) => void
}) {
  const poor = isPoorMatch(typed, matches[0])
  return (
    <div className="space-y-2">
      <div role="status">
        <h3 className="text-xs font-medium">
          {poor ? `Nothing here matches “${typed}” closely. The nearest names are:` : 'Which one is it?'}
        </h3>
      </div>
      <ul className={cn(insetBox({ padding: 'none' }), 'divide-y')} aria-label="Matching places">
        {matches.map((match) => (
          <li key={match.fullAddress}>
            <ResultRow
              className="py-2"
              title={<span className="whitespace-normal break-words">{match.fullAddress}</span>}
              subtitle={PRECISIONS[match.matchPrecision] ?? match.matchPrecision}
              onClick={() => onAccept(match)}
            />
          </li>
        ))}
      </ul>
      {poor && (
        <p className="text-xs leading-5 text-muted-foreground">
          If none is right, try the street address, the town, or place a pin on the map.
        </p>
      )}
    </div>
  )
}

const placeNote = ({ status, areas }: BuilderLocation) => {
  if (status === 'loading') return 'Checking who names whom here…'
  if (status === 'error') return 'Some sources could not be read'
  const names = [areas?.municipality, areas?.regionalDistrict].filter((name) => name != null).map(areaLabel)
  return names.join(' · ') || 'Outside every B.C. regional district'
}

/** Where the words are for: the search and the chosen places. */
export function PlaceCard({
  search,
  locations,
  activeId,
  searchFor,
  onSearchFor,
  onAccept,
  onSelect,
  onRemove,
  onRegion,
  map,
  mapOpen,
  onMapOpenChange,
}: {
  search: AddressSearch
  locations: BuilderLocation[]
  activeId: string | null
  /** Whether the next place joins the list or takes the selected one's position; null while neither is asked. */
  searchFor: 'add' | 'replace' | null
  onSearchFor: (action: 'add' | 'replace' | null) => void
  onAccept: (result: GeocodeResult) => void
  onSelect: (id: string) => void
  onRemove: (id: string) => void
  /** Wording for work across a region, offered while there is no place. */
  onRegion?: () => void
  /** Shown inside the card, behind a toggle, where there is no room for it beside the draft. */
  map: ReactNode
  mapOpen: boolean
  onMapOpenChange: (open: boolean) => void
}) {
  const formOpen = !locations.length || searchFor !== null
  const replacing = searchFor === 'replace'
  const openForm = (action: 'add' | 'replace') => {
    search.setAddress('')
    onSearchFor(action)
  }
  const accept = (result: GeocodeResult) => {
    search.setAddress('')
    onAccept(result)
  }
  const approximate = locations.some(({ result }) => isTownMatch(result) || !isExactMatch(result))
  return (
    <section aria-label="Place" className="min-w-0 space-y-3 rounded-md border bg-card p-4">
      <h2 className="text-sm font-semibold">
        {locations.length
          ? locations.length > 1
            ? `Your places (${locations.length})`
            : 'Your place'
          : 'Where is it?'}
      </h2>
      {locations.length > 0 && (
        <ul className="space-y-1" aria-label="Your places">
          {locations.map((location, index) => (
            <li key={location.id} className="flex min-w-0 items-center gap-1">
              <ResultRow
                accent="teal"
                selected={locations.length > 1 && location.id === activeId}
                onClick={() => onSelect(location.id)}
                leading={
                  <span className="flex size-5 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                    {index + 1}
                  </span>
                }
                title={<span className="whitespace-normal break-words">{location.result.fullAddress}</span>}
                subtitle={<span className="whitespace-normal">{placeNote(location)}</span>}
                className="min-w-0 flex-1"
              />
              <Button
                variant="ghost"
                size="icon-sm"
                touchSize="lg"
                className="text-muted-foreground"
                onClick={() => onRemove(location.id)}
                aria-label={`Remove place ${index + 1}`}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {approximate && (
        <p className="text-xs leading-5 text-muted-foreground">
          A town or street stands for its middle. Use a street address where you can: the next street over can be on
          another Nation’s territory.
        </p>
      )}
      {formOpen ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void search.search(search.address)
          }}
          className="space-y-2"
        >
          <FormField
            label={!locations.length ? 'Address, town or building in B.C.' : replacing ? 'Change it to' : 'Add a place'}
            htmlFor="ack-address"
          >
            <input
              id="ack-address"
              value={search.address}
              onChange={(event) => search.setAddress(event.target.value)}
              placeholder="435 Bernard Avenue, Kelowna"
              autoComplete="street-address"
              enterKeyHint="search"
              className={cn(FORM_INPUT_CLASS, 'w-full min-w-0 touch:min-h-11')}
            />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" touchSize="lg" disabled={search.status === 'loading'}>
              <Search aria-hidden="true" />
              Find place
            </Button>
            <Button type="button" variant="outline" size="sm" touchSize="lg" onClick={() => void search.locate()}>
              <LocateFixed aria-hidden="true" />
              Use my location
            </Button>
            {locations.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                touchSize="lg"
                onClick={() => {
                  search.setAddress('')
                  onSearchFor(null)
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" touchSize="lg" onClick={() => openForm('add')}>
            <Plus aria-hidden="true" />
            Add another place
          </Button>
          <Button variant="outline" size="sm" touchSize="lg" onClick={() => openForm('replace')}>
            Change place{locations.length > 1 ? ` ${locations.findIndex((item) => item.id === activeId) + 1}` : ''}
          </Button>
        </div>
      )}
      {search.status === 'loading' && <InlineAlert loading>Looking for that place…</InlineAlert>}
      {search.status === 'error' && <InlineAlert tone="error">{search.error}</InlineAlert>}
      {search.matches.length > 0 && (
        <Matches typed={search.searched} matches={search.matches} onAccept={(result) => accept(result)} />
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {!locations.length && !search.matches.length && (
          <TextButton
            onClick={() => {
              search.setAddress(SAMPLE)
              void search.search(SAMPLE)
            }}
          >
            Try a sample: UNBC, Prince George
          </TextButton>
        )}
        {onRegion && <TextButton onClick={onRegion}>Speak for a whole region</TextButton>}
        {map && (
          <TextButton aria-expanded={mapOpen} onClick={() => onMapOpenChange(!mapOpen)}>
            {mapOpen ? 'Hide the map' : locations.length ? 'Show on a map' : 'Choose on a map'}
          </TextButton>
        )}
      </div>
      {map && mapOpen && map}
    </section>
  )
}
