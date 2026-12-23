import { LocateFixed, MapPin, Plus, Search, X } from 'lucide-react'
import { useCallback, useState } from 'react'
import { Button } from '@/components/ui/button'
import { FORM_INPUT_CLASS, FormField } from '@/components/ui/form-field'
import { insetBox } from '@/components/ui/inset-box'
import { InlineAlert } from '@/components/ui/map-panels'
import { EmptyHint, ResultRow } from '@/components/ui/result-list'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { TextButton } from '@/components/ui/text-button'
import { cn } from '@/lib/utils'
import { areaLabel } from '../localGovernments'
import type { BuilderLocation } from '../builder'
import type { ConsultationAreas } from '../consultationAreas'
import type { AddressSearch } from '../hooks/useAddressSearch'
import type { GeocodeResult } from '../types'
import { LocationMap, type Coordinate } from './LocationMap'

const SAMPLE = '3333 University Way, Prince George, BC'
const PRECISIONS: Record<string, string> = {
  CIVIC_NUMBER: 'Street address',
  SITE: 'Named site',
  OCCUPANT: 'Named occupant',
  UNIT: 'Unit',
  INTERSECTION: 'Intersection',
  BLOCK: 'Block',
  STREET: 'Street',
  LOCALITY: 'Community',
  COORDINATE: 'Typed coordinates',
}
const EXACT = ['CIVIC_NUMBER', 'SITE', 'OCCUPANT', 'UNIT', 'COORDINATE']
const precisionText = ({ matchPrecision, score }: GeocodeResult) =>
  `${PRECISIONS[matchPrecision] ?? matchPrecision}${score ? ` · score ${score}/100` : ''}`

function MatchConfirmation({
  matches,
  onAccept,
}: {
  matches: GeocodeResult[]
  onAccept: (result: GeocodeResult) => void
}) {
  const [index, setIndex] = useState(0)
  const chosen = matches[index] ?? matches[0]
  const approximate = !EXACT.includes(chosen.matchPrecision) && !chosen.matchPrecision.startsWith('Device')
  return (
    <div className={cn(insetBox({ padding: 'lg' }), 'space-y-3')}>
      <div role="status" className="space-y-1">
        <h3 className="text-sm font-semibold">Confirm this location</h3>
        <p className="break-words text-sm">{chosen.fullAddress}</p>
        <p className="text-xs text-muted-foreground">{precisionText(chosen)}</p>
      </div>
      {(approximate || (chosen.score > 0 && chosen.score < 90)) && (
        <InlineAlert tone="warning">
          This is an approximate match. A community or street stands for its middle, which can be on another Nation’s
          territory. Use a street address or place a pin where you can.
        </InlineAlert>
      )}
      {chosen.faults.length > 0 && (
        <p className="text-xs text-muted-foreground">Address details need review: {chosen.faults.join(', ')}</p>
      )}
      <Button size="sm" touchSize="lg" onClick={() => onAccept(chosen)}>
        Use this location
      </Button>
      {matches.length > 1 && (
        <div>
          <h4 className="mb-1 text-xs font-medium text-muted-foreground">Other matches</h4>
          <ul className={cn(insetBox({ padding: 'none' }), 'divide-y')}>
            {matches.map(
              (match, at) =>
                match !== chosen && (
                  <li key={match.fullAddress}>
                    <ResultRow
                      className="py-2"
                      title={match.fullAddress}
                      subtitle={precisionText(match)}
                      onClick={() => setIndex(at)}
                    />
                  </li>
                ),
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

const locationNote = (location: BuilderLocation) => {
  if (location.status === 'loading') return 'Checking sources…'
  if (location.status === 'error') return 'Source unavailable: retry in Review Nations'
  const areas = [location.areas?.municipality, location.areas?.regionalDistrict]
    .filter((name) => name != null)
    .map(areaLabel)
  return areas.length ? areas.join(' · ') : 'Ready to review'
}

export function LocationStep({
  search,
  locations,
  activeId,
  consultation,
  onAccept,
  onSelect,
  onRemove,
}: {
  search: AddressSearch
  locations: BuilderLocation[]
  activeId: string | null
  consultation: ConsultationAreas | null
  onAccept: (result: GeocodeResult | Coordinate, replace: boolean) => void
  onSelect: (id: string) => void
  onRemove: (id: string) => void
}) {
  const [searchMode, setSearchMode] = useState<'add' | 'replace'>('add')
  const [placement, setPlacement] = useState<{ action: 'add' | 'move'; targetId: string | null } | null>(null)
  const mode = placement?.targetId === activeId ? placement.action : null
  const [picked, setPicked] = useState<Coordinate | null>(null)
  const pending = mode ? picked : null
  const place = (action: 'add' | 'move' | null) => {
    setPlacement(action ? { action, targetId: activeId } : null)
    setPicked(null)
  }
  const select = (id: string) => {
    place(null)
    onSelect(id)
  }
  const pick = useCallback((point: Coordinate) => setPicked(point), [])
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[24rem_minmax(0,1fr)]">
      <div className="min-w-0 space-y-4">
        <section className="space-y-3 rounded-md border bg-card p-4">
          <h2 className="text-sm font-semibold">Where will you speak?</h2>
          {locations.length > 0 && (
            <SegmentedControl
              label="Search action"
              value={searchMode}
              options={[
                { value: 'add', label: 'Add a location' },
                { value: 'replace', label: 'Replace selected' },
              ]}
              onChange={(next) => {
                search.cancel()
                setSearchMode(next)
              }}
            />
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void search.search(search.address)
            }}
            className="space-y-2"
          >
            <FormField label="B.C. address" htmlFor="ack-address">
              <input
                id="ack-address"
                value={search.address}
                onChange={(event) => search.setAddress(event.target.value)}
                placeholder="Street address, place or coordinates"
                autoComplete="street-address"
                enterKeyHint="search"
                className={cn(FORM_INPUT_CLASS, 'w-full min-w-0 touch:min-h-11')}
              />
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" touchSize="lg" disabled={search.status === 'loading'}>
                <Search aria-hidden="true" />
                Find address
              </Button>
              <Button type="button" variant="outline" size="sm" touchSize="lg" onClick={() => void search.locate()}>
                <LocateFixed aria-hidden="true" />
                Use my location
              </Button>
            </div>
          </form>
          {search.status === 'loading' && <InlineAlert loading>Looking for that place…</InlineAlert>}
          {search.status === 'error' && <InlineAlert tone="error">{search.error}</InlineAlert>}
          {search.matches.length > 0 && (
            <MatchConfirmation
              key={search.matches[0].searchTimestamp + search.matches[0].fullAddress}
              matches={search.matches}
              onAccept={(result) => onAccept(result, searchMode === 'replace')}
            />
          )}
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
        </section>
        <section className="space-y-2" aria-label="Locations">
          <h2 className="text-sm font-semibold">Your locations {locations.length > 0 && `(${locations.length})`}</h2>
          {!locations.length && (
            <EmptyHint>
              Search for a B.C. address to begin, or place a pin. You can add more than one location.
            </EmptyHint>
          )}
          {locations.length > 0 && (
            <ul className="space-y-2">
              {locations.map((location, index) => (
                <li key={location.id} className="flex min-w-0 items-center gap-1">
                  <ResultRow
                    accent="teal"
                    selected={location.id === activeId}
                    onClick={() => select(location.id)}
                    leading={
                      <span className="flex size-5 items-center justify-center rounded-full bg-muted text-xs font-semibold tabular-nums">
                        {index + 1}
                      </span>
                    }
                    title={<span className="whitespace-normal break-words">{location.result.fullAddress}</span>}
                    subtitle={<span className="whitespace-normal">{locationNote(location)}</span>}
                    className="min-w-0 flex-1"
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    touchSize="lg"
                    className="text-muted-foreground"
                    onClick={() => onRemove(location.id)}
                    aria-label={`Remove location ${index + 1}`}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <section aria-label="Location map" className="min-w-0 overflow-hidden rounded-md border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b p-2">
          {mode ? (
            <>
              <p role="status" className="min-w-0 flex-1 px-1 text-xs">
                {pending
                  ? `Proposed: ${pending.latitude.toFixed(5)}, ${pending.longitude.toFixed(5)}`
                  : 'Click the map to propose a location.'}
              </p>
              <Button
                size="sm"
                touchSize="lg"
                disabled={!pending}
                onClick={() => {
                  if (pending) onAccept(pending, mode === 'move')
                  place(null)
                }}
              >
                Confirm location
              </Button>
              <Button variant="outline" size="sm" touchSize="lg" onClick={() => place(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" size="sm" touchSize="lg" onClick={() => place('add')}>
                <Plus aria-hidden="true" />
                Add map location
              </Button>
              {locations.some((item) => item.id === activeId) && (
                <Button variant="outline" size="sm" touchSize="lg" onClick={() => place('move')}>
                  <MapPin aria-hidden="true" />
                  Move selected location
                </Button>
              )}
            </>
          )}
        </div>
        <div className="relative h-80 lg:h-[34rem]">
          <LocationMap
            locations={locations}
            activeId={activeId}
            onSelect={select}
            armed={mode !== null}
            pending={pending}
            onPick={pick}
            consultation={consultation}
          />
        </div>
      </section>
    </div>
  )
}
