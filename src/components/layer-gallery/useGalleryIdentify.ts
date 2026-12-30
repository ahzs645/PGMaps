/**
 * What the shown gallery layers hold under a clicked point: each WMS layer asked for its listed fields
 * only (`wmsIdentifyUrl`), a prepared raster read from the value its own layer picked at the click. A
 * new click aborts the reads of the last. Display only: nothing read here reaches a calculation.
 */
import { readWmsWithRetries } from '@/lib/layerGallery/wmsRetry'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { CategoricalRasterPick } from '@/components/ui/map-categorical-raster'
import { CATEGORICAL_PALETTES } from '@/lib/layerGallery/palettes'
import { readIdentify, wmsIdentifyUrl, type IdentifiedFeature } from '@/lib/layerGallery/wms'
import type { GalleryEntry } from './useLayerGallery'

type SnapshotPick = (id: string) => { properties: unknown }[] | null

export type IdentifyResult =
  | { state: 'loading' }
  | { state: 'ready'; features: IdentifiedFeature[] }
  | { state: 'error'; message: string }
  | { state: 'below-zoom'; minZoom: number }
  /** A layer of pictures: nothing to read at a point, and where a value can be read instead. */
  | { state: 'picture'; note: string }

export interface GalleryIdentify {
  active: boolean
  setActive: (active: boolean) => void
  /** The point last asked about. */
  point: [number, number] | null
  results: Record<string, IdentifyResult>
  identify: (point: [number, number], zoom: number, pick?: SnapshotPick) => void
  /** A prepared raster's own pick at a click, passed on by its layer. */
  takePick: (layerId: string, pick: CategoricalRasterPick) => void
  clear: () => void
}

/** A raster's pick and a map click belong to the same press when this close (degrees) and this recent (ms). */
const SAME_PRESS_DEG = 1e-5
const SAME_PRESS_MS = 1000

const blocksResult = (entry: GalleryEntry, pick: CategoricalRasterPick | undefined): IdentifyResult => {
  if (entry.layer.access.kind !== 'categorical-blocks') return { state: 'ready', features: [] }
  if (!pick) return { state: 'ready', features: [] }
  const style = entry.layer.access.styles.find((s) => s.id === entry.choice.style) ?? entry.layer.access.styles[0]
  const palette = CATEGORICAL_PALETTES[style.palette]
  return {
    state: 'ready',
    features: [
      {
        rows: [
          { label: 'Class', value: palette.label(pick.value) },
          { label: 'Read from', value: `${style.label}${pick.overview ? ', generalized overview' : ''}` },
        ],
      },
    ],
  }
}

export function useGalleryIdentify(entries: readonly GalleryEntry[]): GalleryIdentify {
  const [active, setActiveState] = useState(false)
  const [point, setPoint] = useState<[number, number] | null>(null)
  const [results, setResults] = useState<Record<string, IdentifyResult>>({})
  const abort = useRef<AbortController | null>(null)
  const picks = useRef(new Map<string, { pick: CategoricalRasterPick; at: number }>())
  const entriesRef = useRef(entries)
  const pointRef = useRef(point)
  useLayoutEffect(() => {
    entriesRef.current = entries
    pointRef.current = point
  })

  const clear = useCallback(() => {
    abort.current?.abort()
    abort.current = null
    setPoint(null)
    setResults({})
  }, [])
  const setActive = useCallback(
    (next: boolean) => {
      setActiveState(next)
      if (!next) clear()
    },
    [clear],
  )
  useEffect(() => () => abort.current?.abort(), [])

  const identify = useCallback((at: [number, number], zoom: number, pick?: SnapshotPick) => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    pointRef.current = at
    setPoint(at)
    const shown = entriesRef.current.filter((e) => e.choice.visible)
    const now = Date.now()
    const initial: Record<string, IdentifyResult> = {}
    for (const entry of shown) {
      const access = entry.layer.access
      if (access.kind === 'categorical-blocks') {
        const recent = picks.current.get(entry.layer.id)
        const same =
          recent &&
          now - recent.at < SAME_PRESS_MS &&
          Math.abs(recent.pick.longitude - at[0]) < SAME_PRESS_DEG &&
          Math.abs(recent.pick.latitude - at[1]) < SAME_PRESS_DEG
        initial[entry.layer.id] = blocksResult(entry, same ? recent.pick : undefined)
        continue
      }
      if (access.kind === 'tiles') {
        initial[entry.layer.id] = { state: 'picture', note: access.readNote }
        continue
      }
      if (zoom < access.minZoom) {
        initial[entry.layer.id] = { state: 'below-zoom', minZoom: access.minZoom }
        continue
      }
      if (access.kind === 'snapshot') {
        const features = pick?.(entry.layer.id)
        initial[entry.layer.id] = features
          ? { state: 'ready', features: readIdentify({ features }, access.identify) }
          : { state: 'error', message: 'Layer unavailable or still loading.' }
        continue
      }
      initial[entry.layer.id] = { state: 'loading' }
      readWmsWithRetries((u, init) => fetch(u, init), wmsIdentifyUrl(access, entry.choice.style, at, zoom), {
        retries: access.retries ?? 0,
        expect: 'json',
        signal: controller.signal,
      })
        .then((response) => {
          if (!response.ok) throw Error(`The service answered ${response.status}.`)
          return response.json()
        })
        .then((json) => readIdentify(json, access.identify))
        .then(
          (features) => {
            if (!controller.signal.aborted)
              setResults((current) => ({ ...current, [entry.layer.id]: { state: 'ready', features } }))
          },
          (error: unknown) => {
            if (controller.signal.aborted) return
            setResults((current) => ({
              ...current,
              [entry.layer.id]: {
                state: 'error',
                message: error instanceof Error ? error.message : 'The layer could not be read here.',
              },
            }))
          },
        )
    }
    setResults(initial)
  }, [])

  const takePick = useCallback((layerId: string, pick: CategoricalRasterPick) => {
    picks.current.set(layerId, { pick, at: Date.now() })
    const at = pointRef.current
    if (!at || Math.abs(pick.longitude - at[0]) > SAME_PRESS_DEG || Math.abs(pick.latitude - at[1]) > SAME_PRESS_DEG)
      return
    const entry = entriesRef.current.find((e) => e.layer.id === layerId)
    if (entry) setResults((current) => ({ ...current, [layerId]: blocksResult(entry, pick) }))
  }, [])

  return { active, setActive, point, results, identify, takePick, clear }
}
