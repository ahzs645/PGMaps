/**
 * The *Go to* box: a latitude and longitude, a BC UTM point, or a BC address or place name. A coordinate
 * goes there at once; a name lists what the BC Address Geocoder found. Needs a `ToolState` above it.
 */
import * as Effect from 'effect/Effect'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { InlineAlert, SearchInput } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import {
  BC_GEOCODER_CREDIT,
  readTypedPlace,
  searchBcPlaces,
  type FoundPlace,
  type TypedPlace,
} from '@/lib/geo/placeSearch'
import { readFamily } from '@/lib/state/reads'
import { Fetch } from '@/lib/state/services'
import { useRead } from '@/lib/state/web/hooks'

const TIME_LIMIT_MS = 12_000

const placesAtom = readFamily('goTo:places', (name: string) =>
  Effect.gen(function* () {
    if (!name) return [] as FoundPlace[]
    const { fetch } = yield* Fetch
    return yield* Effect.tryPromise({
      try: (signal) => searchBcPlaces(name, fetch, AbortSignal.any([signal, AbortSignal.timeout(TIME_LIMIT_MS)])),
      catch: (error) => (error instanceof Error ? error : Error('The search failed.')),
    })
  }),
)

export function MapGoTo({
  onGo,
  className,
  read = readTypedPlace,
  label = 'Go to a place, address or coordinate',
  placeholder = 'Address, place or 53.91, -122.75',
}: {
  onGo: (place: FoundPlace) => void
  className?: string
  /** Reads the typed line; a page whose places are not all in BC passes its own. */
  read?: (text: string) => TypedPlace
  label?: string
  placeholder?: string
}) {
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const [wrong, setWrong] = useState<string | null>(null)
  const { data: value, loading: reading, error: failure, retry } = useRead(placesAtom(asked))
  const change = (next: string) => {
    setText(next)
    setAsked('')
    setWrong(null)
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim()) return
    const typed = read(text)
    if (typed.kind === 'point') onGo(typed.place)
    if (typed.kind === 'wrong') setWrong(typed.reason)
    if (typed.kind !== 'name') return
    if (asked === text.trim()) retry()
    else setAsked(text.trim())
  }
  return (
    <form onSubmit={submit} className={className} data-testid="map-go-to">
      <div className="flex gap-2">
        <SearchInput
          icon
          className="min-w-0 flex-1"
          aria-label={label}
          placeholder={placeholder}
          value={text}
          onChange={(event) => change(event.target.value)}
          onClear={() => change('')}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!text.trim() || (reading && !!asked)}>
          Go
        </Button>
      </div>
      {wrong && (
        <InlineAlert tone="warning" className="mt-2">
          {wrong}
        </InlineAlert>
      )}
      {asked && (
        <div className="mt-2 space-y-1" aria-live="polite">
          {reading && <p className="text-xs text-muted-foreground">Searching…</p>}
          {failure && <InlineAlert tone="warning">{failure}</InlineAlert>}
          {!reading && !failure && value?.length === 0 && (
            <p className="text-xs text-muted-foreground">Nothing in B.C. matches “{asked}”.</p>
          )}
          {!reading &&
            value?.map((place) => (
              <ResultRow
                key={place.id}
                title={place.name}
                onClick={() => {
                  onGo(place)
                  setAsked('')
                }}
              />
            ))}
          {!reading && !!value?.length && <p className="text-2xs text-muted-foreground">{BC_GEOCODER_CREDIT}</p>}
        </div>
      )}
    </form>
  )
}
