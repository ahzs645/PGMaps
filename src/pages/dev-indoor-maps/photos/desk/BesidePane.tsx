/**
 * The open photo beside the 3D model, in the photo's own panel. The model stands where the answer puts the photo, before
 * that is kept, so a dot that is dragged or a floor that is chosen shows at once whether it is right.
 */
import { lazy, Suspense, useMemo, type ReactNode } from 'react'
import { TilePane } from '@/components/ui/tiled-workspace'
import { photosAround } from '../around'
import type { BesideProps } from '../BesideModel'
import type { LibraryPhoto } from '../library'

const PhotoModel = lazy(() => import('../PhotoModel'))

export function BesidePane({
  photos,
  count,
  children,
  ...beside
}: Omit<BesideProps, 'place' | 'around' | 'onSpot' | 'photo'> & {
  /** As it is being placed. */
  photo?: LibraryPhoto
  photos: readonly LibraryPhoto[]
  /** "3 of 188". */
  count?: string
  /** Shown while no photo is open. */
  children: ReactNode
}) {
  const { photo } = beside
  const around = useMemo(() => (photo ? photosAround(photo, photos) : []), [photo, photos])
  return (
    <TilePane title={photo ? (photo.title ?? photo.name) : 'Photo'} aside={count}>
      {() =>
        photo ? (
          <Suspense
            fallback={
              <p role="status" className="p-3 text-sm">
                Opening the model…
              </p>
            }
          >
            <PhotoModel photos={photos} beside={{ ...beside, photo, around, place: 'panel' }} />
          </Suspense>
        ) : (
          children
        )
      }
    </TilePane>
  )
}
