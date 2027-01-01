import { useEffect, useRef, useState } from 'react'
import type { DeepWells } from '@/lib/drillholes/deepWells'
import type { DeepWellsAnswer } from '@/lib/drillholes/deepWells.worker'
import { inObjectStore } from '@/lib/storage/objectStore'

/** The deep wells' tops, kept in this browser once read. */
const PLACE = { database: 'pgmaps-deep-wells-v1', store: 'wells' }
const KEY = 'current'

export type DeepWellsRead = DeepWells | 'looking' | 'reading' | 'none' | { reason: string }
export const areDeepWells = (read: DeepWellsRead): read is DeepWells => typeof read === 'object' && 'wells' in read

/** The BC Energy Regulator's wells from a file the person opens, or from the last time they did. */
export function useDeepWells(wanted: boolean) {
  const [read, setRead] = useState<DeepWellsRead>('looking')
  const worker = useRef<Worker | null>(null)
  useEffect(() => {
    if (!wanted) return
    let gone = false
    const settle = (kept: DeepWells | undefined) => {
      if (!gone) setRead((now) => (now === 'looking' ? (kept ?? 'none') : now))
    }
    inObjectStore<DeepWells | undefined>(PLACE, 'readonly', (store) => store.get(KEY)).then(settle, () =>
      settle(undefined),
    )
    return () => {
      gone = true
    }
  }, [wanted])
  useEffect(() => () => worker.current?.terminate(), [])
  const open = (file: File) => {
    worker.current?.terminate()
    const next = new Worker(new URL('../../lib/drillholes/deepWells.worker.ts', import.meta.url), { type: 'module' })
    worker.current = next
    setRead('reading')
    next.onmessage = ({ data }: MessageEvent<DeepWellsAnswer>) => {
      next.terminate()
      setRead('wells' in data ? data.wells : data)
      if ('wells' in data)
        inObjectStore(PLACE, 'readwrite', (store) => store.put(data.wells, KEY)).catch(() => {
          // Kept nowhere: the file is opened again next time.
        })
    }
    next.onerror = () => setRead({ reason: 'This browser could not read the file.' })
    next.postMessage(file)
  }
  return { read, open }
}
