import { useEffect, useRef, useState } from 'react'

type Request<Key> = { key: Key; controller: AbortController }
type Result<Key, Value> = { key: Key; data: Value; error?: undefined } | { key: Key; data?: undefined; error: string }

/**
 * Unlike the playback layers, large optional downloads require an explicit
 * click per frame. Keep one successful result, tied to the exact run/area/time
 * or scan identity. A seek invalidates it immediately, before effect cleanup.
 */
export function useFrameDownload<Key, Value>(key: Key | null, read: (signal: AbortSignal) => Promise<Value>) {
  const [result, setResult] = useState<Result<Key, Value>>()
  const [loading, setLoading] = useState<Key | null>(null)
  const pending = useRef<Request<Key> | null>(null)

  function cancel() {
    pending.current?.controller.abort()
    pending.current = null
    setLoading(null)
  }

  useEffect(
    () => () => {
      if (pending.current?.key === key) cancel()
    },
    [key],
  )

  async function load() {
    if (key === null || pending.current?.key === key) return
    pending.current?.controller.abort()
    const controller = new AbortController()
    pending.current = { key, controller }
    setLoading(key)
    setResult(undefined)
    try {
      const data = await read(controller.signal)
      if (!controller.signal.aborted) setResult({ key, data })
    } catch (cause) {
      if (!controller.signal.aborted)
        setResult({ key, error: cause instanceof Error ? cause.message : 'Download failed.' })
    } finally {
      if (pending.current?.controller === controller) {
        pending.current = null
        setLoading(null)
      }
    }
  }

  const current = key !== null && result?.key === key ? result : null
  return {
    data: current?.data ?? null,
    error: current?.error,
    loading: key !== null && loading === key,
    load,
    cancel,
  }
}
