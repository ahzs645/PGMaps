/** "I checked this place", for the photo map and the workplace: its tick, and what that says of its correction. */
import { useRef } from 'react'
import { tickedCheck, type LibraryPhoto } from './library'
import type { Correction } from './useCorrection'

export function useChecked(
  change: (id: string, patch: Partial<LibraryPhoto>) => void,
  { fix, change: say }: Correction,
) {
  /** Each photo as it was when it was ticked here, for when the tick is taken back. */
  const ticked = useRef(new Map<string, LibraryPhoto>())
  return (photo: LibraryPhoto) => {
    change(photo.id, { check: tickedCheck(photo, ticked.current.get(photo.id)) })
    if (photo.check === 'checked') return
    ticked.current.set(photo.id, photo)
    if (fix?.about === 'camera' && fix.state !== 'done') say({ state: 'done' })
  }
}
