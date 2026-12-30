import { useEffect, useState } from 'react'

type Result<T> = { url: string; value: T; error?: never } | { url: string; error: string; value?: never }

/** Never expose the previous model or place while its replacement loads or fails. */
export function useRemote<T>(url: string | null, parse: (json: unknown) => T, delay = 0) {
  const [result, setResult] = useState<Result<T> | null>(null)

  useEffect(() => {
    if (!url) return
    let current = true
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 15_000 + delay)
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(url, { signal: controller.signal })
        if (!response.ok) throw Error('HTTP ' + response.status)
        const value = parse(await response.json())
        if (current) setResult({ url, value })
      } catch (error) {
        if (current) setResult({ url, error: controller.signal.aborted ? 'Timed out' : String(error) })
      } finally {
        clearTimeout(timeout)
      }
    }, delay)
    return () => {
      current = false
      clearTimeout(timer)
      clearTimeout(timeout)
      controller.abort()
    }
  }, [url, parse, delay])

  return result?.url === url ? result : null
}
