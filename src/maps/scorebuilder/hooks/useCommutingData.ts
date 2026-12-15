import { useMemo } from 'react'
import { useFetchData } from '@/hooks/useFetchData'
import { COMMUTING_DATA_PATH, parseCommutingDocument, type CommutingData } from '../lib/commuteLens'

/**
 * BC's 2021 commuting flows between census subdivisions while `enabled`. Built by bcdatamapper's
 * `datascrapers/census/commuting-flows` and synced into `/data/commuting`; `optional` covers a
 * checkout without it, as a 404 or the static host's HTML page.
 */
export function useCommutingData(enabled: boolean): {
  data: CommutingData | null
  loading: boolean
  missing: boolean
} {
  const { data, loading } = useFetchData<unknown>(COMMUTING_DATA_PATH, { enabled, optional: true })
  const parsed = useMemo(() => (data ? parseCommutingDocument(data) : null), [data])
  return { data: enabled ? parsed : null, loading: enabled && loading, missing: enabled && !loading && !parsed }
}
