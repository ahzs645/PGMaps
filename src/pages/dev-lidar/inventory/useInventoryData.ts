import { useAtomValue } from '@effect/atom-react'
import { useState } from 'react'
import { regionalSource } from '../regional/layers'
import crowns from '../regional/data/crowns.grid?url&no-inline'
import refined from '../regional/data/refined.grid?url&no-inline'
import structure from '../regional/data/structure.grid?url&no-inline'
import url from './inventory.generated.json?url'
import { inventoryReadAtom } from '../state/products'
import { shownRead } from '@/lib/state/results'

/** The inventory run, read through `inventoryReadAtom`; shown only while it is of `source`. */
export function useInventoryData(source?: string) {
  const [attempt, setAttempt] = useState(0)
  const { data, error } = shownRead(
    useAtomValue(inventoryReadAtom({ url, source, attempt, extras: { regionalSource, crowns, refined, structure } })),
  )
  return {
    warning: data?.warning ?? '',
    data: data && (!source || data.source_sha256 === source) ? data : null,
    error,
    retry: () => setAttempt((n) => n + 1),
  }
}
