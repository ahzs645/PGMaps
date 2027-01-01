/**
 * The open photo's correction as it is being written. The page has it at once; the library, which draws every photo
 * again for each change, has it once the person rests, goes to another photo or leaves.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { changedFix, resaidIn, saidIn, type PhotoFix } from './fixes'
import type { LibraryPhoto } from './library'

const REST_MS = 700

export interface Correction {
  /** The photo it is of. */
  id?: string
  fix?: PhotoFix
  change: (patch: Partial<PhotoFix>) => void
  /** Adds a person's words to the talk, about one of its notes or about the photo. */
  say: (text: string, more?: { name?: string; note?: string }) => void
  /** Other words for something that was said. Without any it is taken away. */
  resay: (id: string, text: string) => void
  remove: () => void
}

export function useCorrection(
  photo: LibraryPhoto | undefined,
  keep: (id: string, patch: Partial<LibraryPhoto>) => void,
): Correction {
  const [held, setHeld] = useState<{ id: string; fix?: PhotoFix }>()
  const waiting = useRef<{ id: string; fix?: PhotoFix; timer: number }>(undefined)
  const keeper = useRef(keep)
  useEffect(() => {
    keeper.current = keep
  })
  const flush = useCallback(() => {
    const now = waiting.current
    if (!now) return
    waiting.current = undefined
    window.clearTimeout(now.timer)
    keeper.current(now.id, { fix: now.fix })
    setHeld(undefined)
  }, [])
  const id = photo?.id
  useEffect(() => {
    // Before the library itself is sent off (`usePhotoLibrary.ts`), which listens for the same.
    window.addEventListener('pagehide', flush, true)
    return () => {
      window.removeEventListener('pagehide', flush, true)
      flush()
    }
  }, [flush, id])
  const fix = held && held.id === id ? held.fix : photo?.fix
  const put = (next: PhotoFix | undefined) => {
    if (!id) return
    window.clearTimeout(waiting.current?.timer)
    waiting.current = { id, fix: next, timer: window.setTimeout(flush, REST_MS) }
    setHeld({ id, fix: next })
  }
  // From what waits, not from what was drawn last: a note and its words can come in one turn.
  const latest = () => (waiting.current?.id === id ? waiting.current?.fix : photo?.fix)
  return {
    id,
    fix,
    say: (text, more) => {
      const said = { ...more, id: crypto.randomUUID(), by: 'person' as const, text }
      put(saidIn(latest(), said, new Date().toISOString()))
    },
    resay: (comment, text) => {
      const now = latest()
      if (now) put(resaidIn(now, comment, text, new Date().toISOString()))
    },
    change: (patch) => {
      const now = latest()
      put(changedFix(now, patch, new Date().toISOString()))
      // Whoever says that a camera that was put right is right has checked its place.
      if (id && patch.state === 'done' && now?.state === 'look' && now.about === 'camera')
        keep(id, { check: 'checked' })
    },
    remove: () => put(undefined),
  }
}
