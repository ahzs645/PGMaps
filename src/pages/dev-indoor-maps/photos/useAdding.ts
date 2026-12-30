/** Photos that are added, on either page of the library, and the look-up of where each was taken that follows. */
import { useEffect, useEffectEvent, useState } from 'react'
import type { Source } from './importFiles'
import { isMatched, type LibraryPhoto } from './library'
import type { AlikeSearch } from './useAlikeSearch'
import type { PhotoLibrary } from './usePhotoLibrary'

export function useAdding(
  photos: readonly LibraryPhoto[],
  { ready, reading, pictures, add }: PhotoLibrary,
  { among, looking, look, stop, setTrouble }: AlikeSearch,
  /** The heights of the ground are not here yet. */
  waits: boolean,
) {
  /** Looked up among those with a place as soon as their pictures are here. */
  const [came, setCame] = useState<readonly string[]>()
  const [arrived, setArrived] = useState<{ placed: number; left: number }>()
  const lookUp = useEffectEvent((ids: readonly string[]) => {
    const asked = photos.filter(
      (photo) => ids.includes(photo.id) && !isMatched(photo) && !photo.pano && !photo.fix && pictures.has(photo.id),
    )
    if (asked.length && among.length) void look(asked, { came: setArrived }).then(() => setCame(undefined))
    else setCame(undefined)
  })
  useEffect(() => {
    if (came) lookUp(came)
  }, [came])
  return {
    /** Files can be added now. */
    open: ready && !reading && !waits,
    /** New photos are being looked up. */
    lookingUp: !!came && looking !== undefined && !reading,
    /** How many of them were placed by themselves so far, and how many were not. */
    arrived,
    forgetArrived: () => setArrived(undefined),
    async add(files: readonly (File | Source)[]) {
      stop()
      setArrived(undefined)
      const ids = await add(files)
      if (ids.length) setCame(ids)
    },
    failed: () => setTrouble('The files could not be read. Try “Add photos”.'),
  }
}
export type Adding = ReturnType<typeof useAdding>
