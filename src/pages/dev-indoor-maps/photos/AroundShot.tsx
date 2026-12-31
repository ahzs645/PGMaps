/**
 * The photo map's photos taken around the one being matched, on the match page: a press opens one beside it, to match
 * the two together, and the place of one that is matched can be taken to start from.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Images } from 'lucide-react'
import { SidebarSection } from '@/components/ui/map-panels'
import type { Camera } from '../campusPhoto'
import { photosAround, type Around } from './around'
import { cameraOf, type LibraryPhoto } from './library'
import { loadPictures, loadRecords } from './libraryStore'
import { PhotosAround } from './PhotosAround'

const NONE: readonly LibraryPhoto[] = []

export function AroundShot({
  id,
  pose,
  open,
  busy,
  onOpen,
  onStand,
}: {
  /** The photo's own record on the photo map. */
  id: string
  /** Its camera as it is now, which can have moved since it was saved. */
  pose?: Camera
  /** Those that are open here already. */
  open: readonly string[]
  /** One is being opened. */
  busy: boolean
  onOpen: (id: string) => void
  onStand: (one: Around) => void
}) {
  const [records, setRecords] = useState(NONE)
  const [urls, setUrls] = useState<ReadonlyMap<string, string>>(new Map())
  useEffect(() => {
    let live = true
    loadRecords().then(
      (all) => live && setRecords(all),
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [])
  const around = useMemo(() => {
    const photo = records.find((one) => one.id === id)
    if (!photo) return []
    // A panorama has no single view to match.
    return photosAround(
      pose ? { ...photo, camera: cameraOf(pose) } : photo,
      records.filter(({ pano }) => !pano),
    )
  }, [records, id, pose])
  // By name, as a camera that turns gives a new list of the same photos.
  const wanted = around
    .map(({ photo }) => photo.id)
    .sort()
    .join()
  const made = useRef(new Map<string, string>())
  useEffect(() => {
    const all = made.current
    return () => {
      all.forEach((url) => URL.revokeObjectURL(url))
      all.clear()
    }
  }, [])
  useEffect(() => {
    const missing = wanted.split(',').filter((one) => one && !made.current.has(one))
    if (!missing.length) return
    let live = true
    loadPictures(missing, (some) => {
      if (!live) return
      for (const [one, blob] of some) made.current.set(one, URL.createObjectURL(blob))
      setUrls(new Map(made.current))
    }).catch(() => undefined)
    return () => {
      live = false
    }
  }, [wanted])
  if (!around.length) return null
  return (
    <SidebarSection title={`Photos around it · ${around.length}`} icon={Images} className="space-y-1">
      <PhotosAround
        around={around}
        urls={urls}
        marked={open}
        onOpen={(one) => !busy && onOpen(one)}
        onStand={onStand}
      />
      <p className="text-xs text-muted-foreground" role="status">
        {busy
          ? 'Opening the photo…'
          : 'Press one to open it with this photo. The cross-hair starts this photo from where that one stands.'}
      </p>
    </SidebarSection>
  )
}
