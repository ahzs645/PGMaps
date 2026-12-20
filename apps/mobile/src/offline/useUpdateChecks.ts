import { useEffect, useRef, useState } from 'react'
import { updateBatch, type Check } from './checkUpdates'
import { folder, readArea } from './files'
import { readManifest } from './packFiles'
import type { Area } from './area'
import { AppState } from 'react-native'

const interval = 60 * 60 * 1000
export function useUpdateChecks(areas: Area[], offline: boolean, cache: Map<string, Check>, enabled: boolean) {
  const [checks, publish] = useState(() => new Map(cache))
  const [batch, setBatch] = useState<{ done: number; total: number }>()
  const requested = useRef<string | undefined>(undefined)
  const [manual, retry] = useState(0)
  const [active, setActive] = useState(AppState.currentState === 'active')
  const [tick, advance] = useState(0)
  useEffect(() => {
    if (!enabled) return
    setActive(AppState.currentState === 'active')
    const listener = AppState.addEventListener('change', (s) => setActive(s === 'active'))
    const timer = setInterval(() => advance((n) => n + 1), interval)
    return () => {
      clearInterval(timer)
      listener.remove()
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled) {
      requested.current = undefined
      setBatch(undefined)
      return
    }
    const ids = new Set(areas.map((a) => a.id))
    for (const key of cache.keys()) if (!ids.has(key)) cache.delete(key)
    publish(new Map(cache))
    const selected = requested.current
    requested.current = undefined
    const queue = areas.filter((a) =>
      selected ? a.id === selected : Date.now() - (cache.get(a.id)?.at ?? 0) >= interval,
    )
    if (!active || !queue.length || offline) {
      setBatch(undefined)
      return
    }
    const total = queue.length
    let done = 0
    setBatch({ done, total })
    const c = new AbortController(),
      check = updateBatch(c.signal, readArea, fetch, (area) => readManifest(folder(area.id)))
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
  }, [areas, offline, cache, manual, tick, active, enabled])
  return {
    checks,
    running: !!batch,
    batch,
    refresh: (id?: string) => {
      if (batch || offline) return
      requested.current = id
      if (!id) cache.clear()
      retry((n) => n + 1)
    },
  }
}
