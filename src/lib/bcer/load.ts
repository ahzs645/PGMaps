import { useCallback, useEffect, useState } from 'react'
import { fetchJson } from '@/lib/fetchJson'
import { BCER_DATA_BASE } from './data'
import type { BcerWell, BcerWellDetail } from './types'

// One request per file for the life of the page: the views share the 1.6 MB well index and any
// file a tab has already read. A failed read is forgotten so Retry asks again.
const cache = new Map<string, Promise<unknown>>()

/** Reads `<path>.json.gz` from the BCER export, e.g. `operators/237`. */
export function loadBcer<T>(path: string): Promise<T> {
  let request = cache.get(path) as Promise<T> | undefined
  if (!request) {
    request = fetchJson<T>(`${BCER_DATA_BASE}/${path}.json.gz`)
    request.catch(() => cache.delete(path))
    cache.set(path, request)
  }
  return request
}

export function loadWells(): Promise<BcerWell[]> {
  return loadBcer<BcerWell[]>('wells/search')
}

interface DetailManifest {
  batches: Array<{ index: number; minWa: number; maxWa: number }>
}

/** A well's full record, from the batch of 50 that holds its WA number. */
export async function loadWellDetail(waNum: number): Promise<BcerWellDetail | null> {
  const manifest = await loadBcer<DetailManifest>('wells/detail/manifest')
  const batch = manifest.batches.find((entry) => waNum >= entry.minWa && waNum <= entry.maxWa)
  if (!batch) return null
  const records = await loadBcer<Record<string, BcerWellDetail>>(`wells/detail/batch-${batch.index}`)
  return records[String(waNum)] ?? null
}

export interface BcerResource<T> {
  data: T | null
  loading: boolean
  error: string | null
  retry: () => void
}

/** Runs `load` for `key` (null waits) and keeps the last answer for that key. */
export function useBcerResource<T>(key: string | null, load: () => Promise<T>): BcerResource<T> {
  const [state, setState] = useState<{ key: string | null; data: T | null; error: string | null }>({
    key: null,
    data: null,
    error: null,
  })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (key === null) return
    let cancelled = false
    load().then(
      (data) => {
        if (!cancelled) setState({ key, data, error: null })
      },
      (error: unknown) => {
        if (!cancelled)
          setState({ key, data: null, error: error instanceof Error ? error.message : 'Could not load BCER data' })
      },
    )
    return () => {
      cancelled = true
    }
    // `load` follows `key`; a new closure for the same key is not a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const retry = useCallback(() => {
    setState((current) => ({ ...current, key: null }))
    setAttempt((value) => value + 1)
  }, [])
  const current = state.key === key
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    loading: key !== null && (!current || (state.data === null && state.error === null)),
    retry,
  }
}
