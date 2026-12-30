/** The photos that nothing could place, to look over and to place by hand (`PlaceByHand.tsx`), in the order that asks. */
import { MapPin } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SidebarSection } from '@/components/ui/map-panels'
import { ResultRow } from '@/components/ui/result-list'
import { ToggleRow } from '@/components/ui/toggle-row'
import { VirtualResultList } from '@/components/ui/virtual-result-list'
import { fixLine } from './fixes'
import type { LibraryPhoto } from './library'

export function UnplacedList({
  photos,
  areas,
  withAreas,
  urls,
  last,
  busy,
  onAreas,
  onChoose,
}: {
  /** Those that wait for a place. */
  photos: readonly LibraryPhoto[]
  /** Photos of which only the area is known. */
  areas: number
  withAreas: boolean
  urls: ReadonlyMap<string, string>
  /** The one that was open, to come back to. */
  last: string
  busy: boolean
  onAreas: (on: boolean) => void
  /** Asks where one was taken, and then goes on to the next. */
  onChoose: (id: string) => void
}) {
  return (
    <>
      <SidebarSection className="space-y-2">
        {photos.length ? (
          <>
            <p className="text-sm">Choose a photo you know, then click the map where it was taken.</p>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onChoose(photos[0].id)}>
              <MapPin /> Go through them all
            </Button>
          </>
        ) : (
          <p className="text-sm">Every photo has a place, or was said to have none.</p>
        )}
        {!!areas && (
          <ToggleRow
            label="Those with only an area too"
            description={`${areas} photos`}
            active={withAreas}
            onClick={() => onAreas(!withAreas)}
          />
        )}
      </SidebarSection>
      {!!photos.length && (
        <SidebarSection title={`No place yet · ${photos.length}`} icon={MapPin}>
          <div className="-mx-3">
            <VirtualResultList
              items={photos}
              getKey={({ id }) => id}
              estimateSize={100}
              label="Photos with no place"
              revealKey={last || null}
            >
              {(photo) => {
                const url = urls.get(photo.id)
                return (
                  <ResultRow
                    title={<span className="line-clamp-2 whitespace-normal">{photo.title ?? photo.name}</span>}
                    subtitle={[photo.set, photo.taken].filter(Boolean).join(' · ')}
                    meta={photo.fix?.state === 'open' && <span className="line-clamp-2">{fixLine(photo.fix)}</span>}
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
