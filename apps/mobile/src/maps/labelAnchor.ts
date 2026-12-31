/**
 * The layer a weather overlay goes under so the basemap's place names stay on top, as on the web
 * (`firstSymbolLayerId`, `src/lib/layerGallery/order.ts`): the style's first label layer, or the hybrid
 * basemap's raster of places and boundaries.
 *
 * MapLibre React Native offers no way to read the loaded style, so a style given as a URL (the online
 * streets) is fetched here once and read for its first label. The layer id must be in the style the map
 * holds, or MapLibre Native waits for it and never draws the overlay: until the fetch answers, or when it
 * fails, the overlay goes under the app's own shapes (`above.shapes`), over the labels.
 */
import { useEffect, useState } from 'react'
import { above } from './layerOrder'

type StyleLayers = { layers?: ReadonlyArray<{ id: string; type: string; 'source-layer'?: string }> }

/** The hybrid basemap's places and boundaries (`onlineStyle`), drawn as a raster over the imagery. */
const HYBRID_LABELS = 'reference'

/** The label layer of a style object, or undefined when it has none. */
export function labelAnchor(style: unknown): string | undefined {
  const layers = (style as StyleLayers | null)?.layers
  if (!Array.isArray(layers)) return undefined
  return (layers.find((layer) => layer.type === 'symbol') ?? layers.find((layer) => layer.id === HYBRID_LABELS))?.id
}

/**
 * The first label over a street style's roads, for a drawing that takes the roads' place. Some styles name their
 * water before the roads. Undefined for a style without roads, such as a photograph.
 */
export function roadLabelAnchor(style: unknown): string | undefined {
  const layers = (style as StyleLayers | null)?.layers ?? []
  const last = layers.findLastIndex((layer) => layer.type === 'line' && layer['source-layer'] === 'transportation')
  return last < 0 ? undefined : layers.slice(last).find((layer) => layer.type === 'symbol')?.id
}

const FETCH_TIMEOUT_MS = 10_000
const anchors = new Map<string, string | null>()
const roadAnchors = new Map<string, string | undefined>()
const pending = new Map<string, Promise<string | null>>()

/** The label layer of the style at `url`, fetched once per session; null when it has none or cannot be read. */
export function fetchLabelAnchor(url: string, load: typeof fetch = fetch): Promise<string | null> {
  if (anchors.has(url)) return Promise.resolve(anchors.get(url)!)
  const running = pending.get(url)
  if (running) return running
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  const request = load(url, { signal: controller.signal })
    .then((response) => (response.ok ? response.json() : Promise.reject(Error(String(response.status)))))
    .then((style: unknown) => {
      const anchor = labelAnchor(style) ?? null
      anchors.set(url, anchor)
      roadAnchors.set(url, roadLabelAnchor(style))
      return anchor
    })
    // Not kept: the next style change or mount tries again.
    .catch(() => null)
    .finally(() => {
      clearTimeout(timer)
      pending.delete(url)
    })
  pending.set(url, request)
  return request
}

/** The `beforeId` for an overlay that should sit under the basemap's labels in `style`. */
export function useLabelAnchor(style: string | object): string {
  const url = typeof style === 'string' ? style : null
  const [fetched, setFetched] = useState<{ url: string; anchor: string | null } | null>(() =>
    url && anchors.has(url) ? { url, anchor: anchors.get(url)! } : null,
  )
  useEffect(() => {
    if (!url || fetched?.url === url) return
    let live = true
    void fetchLabelAnchor(url).then((anchor) => {
      if (live) setFetched({ url, anchor })
    })
    return () => {
      live = false
    }
  }, [url, fetched?.url])
  const anchor = url ? (fetched?.url === url ? fetched.anchor : undefined) : labelAnchor(style)
  return anchor ?? above.shapes
}

/** The same for a drawing in place of the roads: `fallback` when the streets cannot be read, none without streets. */
export function useRoadLabelAnchor(style: string | object, fallback: string): string | undefined {
  const url = typeof style === 'string' ? style : null
  const [read, setRead] = useState<{ url: string; anchor?: string } | null>(() =>
    url && roadAnchors.has(url) ? { url, anchor: roadAnchors.get(url) } : null,
  )
  useEffect(() => {
    if (!url || read?.url === url) return
    let live = true
    void fetchLabelAnchor(url).then(() => {
      if (live) setRead({ url, anchor: roadAnchors.get(url) })
    })
    return () => {
      live = false
    }
  }, [url, read?.url])
  if (!url) return roadLabelAnchor(style)
  return read?.url === url ? (read.anchor ?? fallback) : undefined
}

/** Forgets fetched anchors (tests). */
export function clearLabelAnchors() {
  anchors.clear()
  roadAnchors.clear()
  pending.clear()
}
