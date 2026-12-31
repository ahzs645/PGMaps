import { useCallback, useEffect, useState } from 'react'
import { fetchJson } from '@/lib/fetchJson'

export function useSnapshot<T>(file: string | null) {
  return useResource(file ? '/data/bc/drone/' + file : null, fetchJson<T>)
}

export function useFeed<T>(url: string | null, parse: (response: Response) => Promise<T>) {
  const load = useCallback(
    async (path: string, signal: AbortSignal) => {
      const response = await fetch(path, { signal })
      if (!response.ok) throw Error(String(response.status))
      return parse(response)
    },
    [parse],
  )
  return useResource(url, load)
}

// Keep a response tied to the URL that requested it. In particular, never
// show the previous pin's readings while its replacement is loading.
function useResource<T>(url: string | null, load: (url: string, signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState<{ url: string; attempt: number; data: T | null }>()
  const data = result?.url === url && result.attempt === attempt ? result.data : undefined
  const loading = !!url && data === undefined
  useEffect(() => {
    if (!url || !loading) return
    const controller = new AbortController()
    const start = window.setTimeout(async () => {
      try {
        const data = await load(url, controller.signal)
        if (!controller.signal.aborted) setResult({ url, attempt, data })
      } catch {
        if (!controller.signal.aborted) setResult({ url, attempt, data: null })
      }
    }, 250)
    return () => {
      clearTimeout(start)
      controller.abort()
    }
  }, [url, attempt, load, loading])
  const refresh = useCallback(() => setAttempt((n) => n + 1), [])
  return { data, loading, failed: data === null, refresh }
}
