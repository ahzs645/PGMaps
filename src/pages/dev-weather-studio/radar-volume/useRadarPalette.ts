import { useEffect, useMemo, useRef, useState } from 'react'
import { paletteVisible, readPalette, readWxTools, reflectivityLegend, type ReflectivityPalette } from './palette'

/** Kept out of scene state, browser storage and shared links. */
export function useRadarPalette(minimum: number) {
  const [table, setTable] = useState<ReflectivityPalette | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const legend = useMemo(() => reflectivityLegend(minimum, table), [minimum, table])
  const hidden = table !== null && !paletteVisible(table.colors, minimum)
  useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = null
    },
    [],
  )

  async function load(source: File | string) {
    pending.current?.abort()
    const request = new AbortController()
    pending.current = request
    const remote = typeof source === 'string'
    const timer = remote ? setTimeout(() => request.abort(), 12000) : undefined
    setLoading(true)
    setError('')
    try {
      const next = remote ? await readWxTools(source, request.signal) : await readPalette(source)
      if (pending.current === request && !request.signal.aborted) setTable(next)
    } catch (cause) {
      if (pending.current === request) {
        if (request.signal.aborted) setError('WxTools timed out. Try again or open a local file.')
        else if (remote && cause instanceof TypeError) setError('Cannot reach WxTools. Try again or open a local file.')
        else setError(cause instanceof Error ? cause.message : 'Unable to read the palette.')
      }
    } finally {
      clearTimeout(timer)
      if (pending.current === request) {
        pending.current = null
        setLoading(false)
      }
    }
  }

  function reset() {
    pending.current?.abort()
    pending.current = null
    setLoading(false)
    setTable(null)
    setError('')
  }

  return { table, legend, load, reset, error, hidden, loading }
}

export type RadarPalette = ReturnType<typeof useRadarPalette>
