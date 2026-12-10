import { useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import url from './inventory.generated.json?url'
import { inventoryReadAtom } from '../state/products'
import { shownRead } from '@/lib/state/results'

/** The inventory run, read through `inventoryReadAtom`; shown only while it is of `source`. */
export function useInventoryData(source?: string) {
  const [attempt, setAttempt] = useState(0)
  const { data, error } = shownRead(useAtomValue(inventoryReadAtom({ url, source, attempt })))
  return {
    data: data && (!source || data.source_sha256 === source) ? data : null,
    error,
    retry: () => setAttempt((n) => n + 1),
  }
}
