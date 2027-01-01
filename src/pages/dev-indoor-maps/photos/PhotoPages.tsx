/**
 * The pages of the photo library (`?view=photos`): the photo map, and the photo workplace. The library, its pictures,
 * the matcher and what a person is saying of a photo are held here, over both, so going from one to the other neither
 * reads the library again nor loses anything.
 */
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { FileDropTarget } from '@/components/ui/file-drop-target'
import { useMediaQuery } from '@/hooks/useMediaQuery'
import { useRead } from '@/lib/state/web/hooks'
import { groundAtom } from '../state/web'
import { FromImmich } from './FromImmich'
import { listOf } from './desk/deskList'
import { byTime } from './library'
import { PhotoLibrary } from './PhotoLibrary'
import { SamePhotos } from './SamePhotos'
import { serverAddress, serverAt } from './photoServer'
import { useAdding } from './useAdding'
import { useAlikeSearch } from './useAlikeSearch'
import { usePhotoLibrary } from './usePhotoLibrary'
import { usePlacing } from './usePlacing'

const SharedPhotoMap = lazy(() => import('./SharedPhotoMap'))
const PhotoDesk = lazy(() => import('./desk/PhotoDesk'))

export default function PhotoPages() {
  if (document.querySelector('meta[name="pgmaps-public-photos"][content="1"]'))
    return (
      <Suspense fallback={<p role="status">Opening the shared photos…</p>}>
        <SharedPhotoMap />
      </Suspense>
    )
  return <PrivatePhotoPages />
}

function PrivatePhotoPages() {
  const { data: ground, loading } = useRead(groundAtom)
  const library = usePhotoLibrary(ground)
  const photos = useMemo(() => byTime(library.photos ?? []), [library.photos])
  const placing = usePlacing(photos, library, ground)
  const search = useAlikeSearch(photos, library, ground)
  const adding = useAdding(photos, library, search, loading)
  const [params, setParams] = useSearchParams()
  const [immich, setImmich] = useState(false)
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
  const { known } = library
  const onImmich = () => setImmich(true)
  const pages = { library, photos, ground, adding, placing, search, onImmich }
  const openPhoto = (id: string) =>
    setParams(() => {
      const now = new URLSearchParams(window.location.search)
      for (const key of ['thing', 'spot', 'beside', 'list']) now.delete(key)
      now.set('photo', id)
      return now
    })
  // The whole page, as a photo dropped beside the target would take the page's place in the browser.
  const takesFiles = (page: ReactNode) => (
    <FileDropTarget
      className="h-full"
      label="Drop photos, folders or a library file"
      hint="Those that are here already are left out. Each new photo is looked up among those that have a place."
      disabled={!adding.open}
      onPickedFiles={(files) => void adding.add(files.map(({ file }) => file))}
      onError={adding.failed}
    >
      {page}
      {(!!known.here.length || !!known.copies.length) && (
        <SamePhotos
          known={known}
          photos={photos}
          urls={library.urls}
          onSettle={(choices) => void library.settleCopies(choices)}
          onClose={library.forgetKnown}
          onOpen={(id) => {
            library.forgetKnown()
            openPhoto(id)
          }}
        />
      )}
      {immich && (
        <FromImmich
          library={photos}
          disabled={!adding.open}
          onBring={(sources) => {
            setImmich(false)
            void adding.add(sources)
          }}
          onOpen={(id) => {
            setImmich(false)
            openPhoto(id)
          }}
          onClose={() => setImmich(false)}
        />
      )}
    </FileDropTarget>
  )
  if (desk && photos.length)
    return takesFiles(
      <Suspense
        fallback={
          <p role="status" className="p-6">
            Opening the photo workplace…
          </p>
        }
      >
        <PhotoDesk {...pages} />
      </Suspense>,
    )
  return takesFiles(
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
    />,
  )
}
