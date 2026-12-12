import { useEffect, useState } from 'react'
import { updateBatch, type Check } from './checkUpdates'
import { readArea } from './files'
import type { Area } from './area'
import { AppState } from 'react-native'

const interval = 60 * 60 * 1000
export function useUpdateChecks(areas: Area[], offline: boolean, cache: Map<string, Check>) {
  const [checks, publish] = useState(() => new Map(cache))
  const [batch, setBatch] = useState<{ done: number; total: number }>()
  const [manual, retry] = useState(0)
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [tick, advance] = useState(0)
  useEffect(() => {
    const listener = AppState.addEventListener('change', (s) => setActive(s === 'active'))
    const timer = setInterval(() => advance((n) => n + 1), interval)
    return () => {
      clearInterval(timer)
      listener.remove()
    }
  }, [])
  useEffect(() => {
    const ids = new Set(areas.map((a) => a.id))
    for (const key of cache.keys()) if (!ids.has(key)) cache.delete(key)
    const queue = areas.filter((a) => Date.now() - (cache.get(a.id)?.at ?? 0) >= interval)
    if (!active || !queue.length || offline) {
      setBatch(undefined)
      return
    }
    const total = queue.length
    let done = 0
    setBatch({ done, total })
    const c = new AbortController(),
      check = updateBatch(c.signal, readArea)
    async function worker() {
      while (!c.signal.aborted) {
        const area = queue.shift()
        if (!area) return
        const result = await check(area)
        if (c.signal.aborted) return
        cache.set(area.id, result)
        publish(new Map(cache))
        setBatch({ done: ++done, total })
      }
    }
    void Promise.all([worker(), worker()]).finally(() => {
      if (!c.signal.aborted) setBatch(undefined)
    })
    return () => c.abort()
  }, [areas, offline, cache, manual, tick, active])
  return {
    checks,
    running: !!batch,
    batch,
    refresh: () => {
      if (batch || offline) return
      cache.clear()
      retry((n) => n + 1)
    },
  }
}
