/**
 * The open photo beside the 3D model, in the photo's own panel. The model stands where the answer puts the photo, before
 * that is kept, so a dot that is dragged or a floor that is chosen shows at once whether it is right.
 */
import { lazy, Suspense, useMemo, type ReactNode } from 'react'
import { TilePane } from '@/components/ui/tiled-workspace'
import { photosAround } from '../around'
import type { BesideProps } from '../BesideModel'
import type { LibraryPhoto } from '../library'
import type { Found } from '../PhotoModel'
import type { AskedSpot } from '../sight'

const PhotoModel = lazy(() => import('../PhotoModel'))

export function BesidePane({
  photos,
  count,
  inSpace,
  spot,
  onSpot,
  onFound,
  actions,
  children,
  ...beside
}: Omit<BesideProps, 'place' | 'around' | 'spot' | 'onSpot' | 'photo'> & {
  /** As it is being placed. */
  photo?: LibraryPhoto
  photos: readonly LibraryPhoto[]
  /** "3 of 188". */
  count?: string
  /** Hangs the photos around it in the campus, in place of the two pictures. */
  inSpace: boolean
  /** The spot whose photos are looked for. A click in a picture asks for one, where it is wanted. */
  spot?: AskedSpot
  onSpot?: (spot: AskedSpot) => void
  onFound?: (found: Found) => void
  /** In the title bar. */
  actions?: ReactNode
  /** Shown while no photo is open. */
  children: ReactNode
}) {
  const { photo } = beside
  const around = useMemo(() => (photo ? photosAround(photo, photos) : []), [photo, photos])
  return (
    <TilePane title={photo ? (photo.title ?? photo.name) : 'Photo'} aside={count} actions={actions}>
      {() =>
        photo ? (
          <Suspense
            fallback={
              <p role="status" className="p-3 text-sm">
                Opening the model…
              </p>
            }
          >
            <PhotoModel
              photos={photos}
              spot={spot}
              onSpot={onSpot}
              onFound={onFound}
              beside={{ ...beside, photo, around, place: 'panel' }}
              space={inSpace ? { around, onOpen: beside.onOpen } : undefined}
            />
          </Suspense>
        ) : (
          children
        )
      }
    </TilePane>
  )
}
