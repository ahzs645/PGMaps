/**
 * The photos that nothing could place, to look over and to place by hand (`PlaceByHand.tsx`), in the order that asks.
 * Those that were said to have no place are beside them, each with why, for somebody who knows better.
 */
import { HelpCircle, MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectField } from '@/components/ui/form-field'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { ToggleRow } from '@/components/ui/toggle-row'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { fixLine } from './fixes'
import { whyNoPlace, type LibraryPhoto } from './library'

export type UnplacedShown = 'unplaced' | 'cannot'

export function UnplacedList({
  photos,
  cannot,
  shown,
  areas,
  withAreas,
  urls,
  last,
  busy,
  onShown,
  onAreas,
  onChoose,
}: {
  /** Those that wait for a place. */
  photos: readonly LibraryPhoto[]
  /** Those that were said to have none. */
  cannot: readonly LibraryPhoto[]
  shown: UnplacedShown
  /** Photos of which only the area is known. */
  areas: number
  withAreas: boolean
  urls: ReadonlyMap<string, string>
  /** The one that was open, to come back to. */
  last: string
  busy: boolean
  onShown: (shown: UnplacedShown) => void
  onAreas: (on: boolean) => void
  /** Opens one of those shown: to ask where it was taken, or to see why it has no place. */
  onChoose: (id: string) => void
}) {
  const hopeless = shown === 'cannot'
  const items = hopeless ? cannot : photos
  return (
    <>
      <SidebarSection className="space-y-2">
        <SelectField label="Show" value={shown} onChange={(event) => onShown(event.target.value as UnplacedShown)}>
          <option value="unplaced">Waiting for a place ({photos.length.toLocaleString()})</option>
          <option value="cannot">Cannot be placed ({cannot.length.toLocaleString()})</option>
        </SelectField>
        {hopeless ? (
          <p className="text-sm">
            {cannot.length
              ? 'These do not show where on campus they were taken. If you know one, open it and place it.'
              : 'No photo was said to have no place.'}
          </p>
        ) : photos.length ? (
          <>
            <p className="text-sm">Choose a photo you know, then click the map where it was taken.</p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onChoose(photos[0].id)}>
              <MapPin /> Go through them all
            </Button>
          </>
        ) : (
          <p className="text-sm">Every photo has a place, or was said to have none.</p>
        )}
        {!hopeless && !!areas && (
          <ToggleRow
            label="Those with only an area too"
            description={`${areas} photos`}
            active={withAreas}
            onClick={() => onAreas(!withAreas)}
          />
        )}
      </SidebarSection>
      {!!items.length && (
        <SidebarSection
          title={`${hopeless ? 'Cannot be placed' : 'No place yet'} · ${items.length}`}
          icon={hopeless ? HelpCircle : MapPin}
        >
          <div className="-mx-3">
            <VirtualResultList
              key={shown}
              items={items}
              getKey={({ id }) => id}
              estimateSize={100}
              label={hopeless ? 'Photos that cannot be placed' : 'Photos with no place'}
              revealKey={last || null}
            >
              {(photo) => {
                const url = urls.get(photo.id)
                const said = hopeless ? whyNoPlace(photo) : photo.fix?.state === 'open' && fixLine(photo.fix)
                return (
                  <ResultRow
                    title={<span className="line-clamp-2 whitespace-normal">{photo.title ?? photo.name}</span>}
                    subtitle={[photo.set, photo.taken].filter(Boolean).join(' · ')}
                    meta={said && <span className={hopeless ? 'whitespace-normal' : 'line-clamp-2'}>{said}</span>}
                    leading={
                      url ? (
                        <img src={url} alt="" loading="lazy" className="h-20 w-28 rounded object-cover" />
                      ) : (
                        <span className="block h-20 w-28 rounded bg-muted" />
                      )
                    }
                    onClick={() => onChoose(photo.id)}
                  />
                )
              }}
            </VirtualResultList>
          </div>
        </SidebarSection>
      )}
    </>
  )
}
