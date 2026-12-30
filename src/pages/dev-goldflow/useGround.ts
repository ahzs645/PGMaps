import { useCallback, useEffect, useRef, useState } from 'react'
import type { Ground } from '@/lib/goldflow/ground'
import type { GroundSource } from './terrainFiles'

/** A study's bare ground, read once and kept: straight away when `wanted`, unless it is worth asking about first. */
export function useGround(source: GroundSource | null, wanted: boolean) {
  const [ground, setGround] = useState<Ground | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const asked = useRef(false)
  const load = useCallback(async () => {
    if (!source || asked.current) return
    asked.current = true
    setBusy(true)
    setError(null)
    try {
      setGround(await source.load())
    } catch (reason) {
      asked.current = false
      setError(reason instanceof Error ? reason.message : 'The terrain could not be read.')
    } finally {
      setBusy(false)
    }
  }, [source])
  const free = wanted && !!source && !source.ask
  useEffect(() => {
    if (free) void load()
  }, [free, load])
  return { source, ground, error, busy, load }
}
