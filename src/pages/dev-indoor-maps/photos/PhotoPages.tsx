/**
 * The pages of the photo library (`?view=photos`): the photo map, and the photo workplace. The library, its pictures,
 * the matcher and what a person is saying of a photo are held here, over both, so going from one to the other neither
 * reads the library again nor loses anything.
 */
import { lazy, Suspense, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useRead } from '@/lib/state/web/hooks'
import { groundAtom } from '../state/web'
import { listOf } from './desk/deskList'
import { byTime } from './library'
import { PhotoLibrary } from './PhotoLibrary'
import { serverAddress, serverAt } from './photoServer'
import { useAlikeSearch } from './useAlikeSearch'
import { usePhotoLibrary } from './usePhotoLibrary'
import { usePlacing } from './usePlacing'

const PhotoDesk = lazy(() => import('./desk/PhotoDesk'))

export default function PhotoPages() {
  const { data: ground, loading } = useRead(groundAtom)
  const library = usePhotoLibrary(ground)
  const photos = useMemo(() => byTime(library.photos ?? []), [library.photos])
  const placing = usePlacing(photos, library, ground)
  const search = useAlikeSearch(photos, library, ground)
  const [params, setParams] = useSearchParams()
  /** On a phone the photo map's own sheet asks, over the map. */
  const wide = useMediaQuery('(min-width: 768px)')
  // A link to someone else's server is joined first, on the photo map.
  const joins = params.get('server')
  const here = !joins || serverAddress(joins) === serverAt
  const desk = wide && here && (params.has('desk') || params.has('hand'))
  if (desk && !library.photos && !library.notes.length)
    return (
      <p role="status" className="p-6">
        Reading the photos…
      </p>
    )
  const pages = { library, photos, ground, waits: loading, placing, search }
  if (desk && photos.length)
    return (
      <Suspense
        fallback={
          <p role="status" className="p-6">
            Opening the photo workplace…
          </p>
        }
      >
        <PhotoDesk {...pages} />
      </Suspense>
    )
  return (
    <PhotoLibrary
      {...pages}
      onDesk={
        wide
          ? (id) =>
              setParams(() => {
                const now = new URLSearchParams(window.location.search)
                for (const key of ['hand', 'thing', 'spot', 'photo']) now.delete(key)
                now.set('desk', id ? listOf(photos.find((photo) => photo.id === id)) : 'all')
                if (id) now.set('photo', id)
                // The model stays open beside the photo.
                else now.delete('beside')
                return now
              })
          : undefined
      }
    />
  )
}
