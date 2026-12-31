import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FeatureCollection, Geometry } from 'geojson'

import { readQueryInParts } from '@/lib/arcgisQueryParts'
import { fetchJson } from '@/lib/fetchJson'
import type { AreaExplorerLevelDef } from '@/lib/projectAreaExplorer'
import { loadStorySource } from '@/maps/project-story/storySources'

import { areaRows, displayCollection, type AreaRow } from './areaModel'

export type LevelData =
  | { status: 'loading' }
  | { status: 'error'; error: string }
  | {
      status: 'ready'
      rows: AreaRow[]
      /** What the map draws, keyed by `AREA_ID`. */
      display: FeatureCollection<Geometry, Record<string, string | number | null>>
    }

const LOADING: LevelData = { status: 'loading' }

function readLevel(level: AreaExplorerLevelDef, signal: AbortSignal) {
  const parts = level.parts
  return loadStorySource(
    { data: level.data, attributes: level.attributes },
    signal,
    parts ? (s) => readQueryInParts(level.data, parts, (url, sig) => fetchJson<unknown>(url, sig), s) : undefined,
  )
}

/**
 * Each wanted level read once (polygons and joined records) and kept while the page is open, so
 * moving between levels reads nothing again. Once a wanted level is ready the others are read
 * behind it, so a level's tab opens on its polygons rather than on the service's wait. A failed
 * level is read again only through `retry`.
 */
export function useAreaLevels(levels: readonly AreaExplorerLevelDef[], wanted: readonly string[]) {
  const [data, setData] = useState<Record<string, LevelData>>({})
  const started = useRef(new Set<string>())
  const aborts = useRef(new Map<string, AbortController>())
  const [attempt, setAttempt] = useState(0)
  const anyReady = wanted.some((id) => data[id]?.status === 'ready')

  useEffect(() => {
    const reading = anyReady ? [...wanted, ...levels.map((l) => l.id).filter((id) => !wanted.includes(id))] : wanted
    for (const id of reading) {
      if (started.current.has(id)) continue
      const level = levels.find((l) => l.id === id)
      if (!level) continue
      started.current.add(id)
      const abort = new AbortController()
      aborts.current.set(id, abort)
      readLevel(level, abort.signal)
        .then((collection) => {
          aborts.current.delete(id)
          const rows = areaRows(collection, level)
          if (!rows.length) throw Error(`No ${level.plural} were found in the source.`)
          setData((current) => ({
            ...current,
            [id]: { status: 'ready', rows, display: displayCollection(collection, level) },
          }))
        })
        .catch((error: unknown) => {
          if (abort.signal.aborted) return
          aborts.current.delete(id)
          started.current.delete(id)
          setData((current) => ({
            ...current,
            [id]: { status: 'error', error: error instanceof Error ? error.message : 'The source could not be read.' },
          }))
        })
    }
  }, [levels, wanted, attempt, anyReady])

  useEffect(() => {
    const running = aborts.current
    const begun = started.current
    // A read stopped here is forgotten, so a remount (StrictMode's included) starts it again.
    return () => {
      running.forEach((abort, id) => {
        abort.abort()
        begun.delete(id)
      })
      running.clear()
    }
  }, [])

  // A failed level is forgotten on retry, so it reads as loading until its new answer.
  const retry = useCallback(() => {
    setData((current) => Object.fromEntries(Object.entries(current).filter(([, level]) => level.status !== 'error')))
    setAttempt((n) => n + 1)
  }, [])
  // A wanted level with no answer yet is loading.
  const shown = useMemo(() => {
    const all: Record<string, LevelData> = { ...data }
    for (const id of wanted) all[id] ??= LOADING
    return all
  }, [data, wanted])
  return { data: shown, retry }
}
