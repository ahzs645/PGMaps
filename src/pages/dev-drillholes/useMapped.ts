import { useEffect, useState } from 'react'
import { boxFilter, FAULTS, UNITS } from '@/lib/drillholes/mapped'
import type { Site } from '@/lib/drillholes/sites'
import { wfsPages, type RawFeature } from '@/lib/forestry/wfsReads'

const MOST_FEATURES = 2000

export interface Mapped {
  faults: readonly RawFeature[]
  /** Null until they arrive: their outlines are large. */
  units: readonly RawFeature[] | null
}

/**
 * The Province's mapped faults and rock units round a report's holes. Only a rounded box is asked for, never a hole's
 * place. Null until the faults are read; 'failed' offline or where the holes share no one patch of ground.
 */
export function useMapped(sites: readonly Site[] | null): Mapped | 'failed' | null {
  const [read, setRead] = useState<{ sites: readonly Site[]; mapped: Mapped | 'failed' } | null>(null)
  const filter = sites && boxFilter(sites)
  useEffect(() => {
    if (!sites || !filter) return
    const stop = new AbortController()
    const ask = (query: typeof FAULTS | typeof UNITS) =>
      wfsPages({ ...query, fetch: (...args) => fetch(...args), signal: stop.signal, filter, cap: MOST_FEATURES })
    ask(FAULTS)
      .then(async (faults) => {
        if (stop.signal.aborted) return
        setRead({ sites, mapped: { faults, units: null } })
        // Without the units the layers still stand.
        const units = await ask(UNITS).catch(() => null)
        if (units && !stop.signal.aborted) setRead({ sites, mapped: { faults, units } })
      })
      .catch(() => {
        if (!stop.signal.aborted) setRead({ sites, mapped: 'failed' })
      })
    return () => stop.abort()
  }, [sites, filter])
  if (!sites) return null
  return filter ? (read?.sites === sites ? read.mapped : null) : 'failed'
}
