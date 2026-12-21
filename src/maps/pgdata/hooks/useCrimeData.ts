import { useEffect, useState } from 'react'
import type { CrimeIncident } from '../types'

import { readCrimeHistory } from '../crimeData'
import { fetchJson } from '@/lib/fetchJson'

export function useCrimeData(enabled = true) {
  const [incidents, setIncidents] = useState<CrimeIncident[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) {
      setLoading(false)
      setError(null)
      return
    }

    const controller = new AbortController()

    async function loadData() {
      setLoading(true)
      setError(null)
      try {
        const { incidents, partial, coverage } = await readCrimeHistory(fetchJson, controller.signal)
        if (controller.signal.aborted) return
        setIncidents(incidents)
        if (partial) setError(coverage + '. Some pages or locations are missing. Retry before comparing dates.')
      } catch (err) {
        if (controller.signal.aborted || (err as Error).name === 'AbortError') return
        setError((err as Error).message || 'Unable to load crime data')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    loadData()
    return () => controller.abort()
  }, [enabled])

  return { incidents, loading, error }
}
