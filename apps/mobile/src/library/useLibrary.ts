import { useEffect, useState } from 'react'
import type { LibraryRecords } from '@/lib/library/model'
import { fieldLibrary } from './fieldLibrary'

/** The library's live records, read again after every write. */
export function useLibrary(active: boolean) {
  const store = fieldLibrary()
  const [records, setRecords] = useState<LibraryRecords | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!active) return
    let current = true
    const read = () =>
      void store
        .records()
        .then((r) => current && (setRecords(r), setError(null)))
        .catch((e: Error) => current && setError(e.message))
    read()
    const stop = store.subscribe(read)
    return () => {
      current = false
      stop()
    }
  }, [active, store])
  return { store, records, error }
}
