/**
 * A gallery layer's legend in its shown style: the WMS's JSON legend, read once a style for the page's
 * life, or a prepared raster's palette.
 */
import { useEffect, useMemo, useState } from 'react'
import { snapshotLegend } from '@/lib/layerGallery/snapshot'
import { CATEGORICAL_PALETTES } from '@/lib/layerGallery/palettes'
import type { GalleryLayer } from '@/lib/layerGallery/types'
import { readLegend, wmsLegendUrl, type LegendRow } from '@/lib/layerGallery/wms'
import { readWmsWithRetries } from '@/lib/layerGallery/wmsRetry'
import type { GalleryEntry } from './useLayerGallery'

export type GalleryLegend =
  | { state: 'loading' }
  | { state: 'ready'; rows: LegendRow[]; more: number }
  | { state: 'error'; message: string }

const legends = new Map<string, Promise<{ rows: LegendRow[]; more: number }>>()

function loadLegend(url: string, label: string, retries = 0) {
  let pending = legends.get(url)
  if (!pending) {
    // `fetch` called through, never handed over unbound: the browser's refuses any `this` but the window.
    pending = readWmsWithRetries((u, init) => fetch(u, init), url, { retries, expect: 'json' })
      .then((response) => {
        if (!response.ok) throw Error(`The legend service answered ${response.status}.`)
        return response.json()
      })
      .then((json) => readLegend(json, label))
    // A failed read is asked again next time rather than remembered.
    pending.catch(() => legends.delete(url))
    legends.set(url, pending)
  }
  return pending
}

function paletteLegend(layer: GalleryLayer, style: string): GalleryLegend | null {
  const access = layer.access
  if (access.kind === 'wms') return null
  if (access.kind === 'snapshot') return { state: 'ready', more: 0, rows: snapshotLegend(access, layer.label) }
  const palette =
    CATEGORICAL_PALETTES[
      access.kind === 'tiles' ? access.palette : (access.styles.find((s) => s.id === style) ?? access.styles[0]).palette
    ]
  return {
    state: 'ready',
    more: 0,
    rows: palette.legend.map((row) => ({ label: row.label, swatch: { kind: 'area', fill: row.color } })),
  }
}

/**
 * Every shown entry's legend, by layer id, for a tool's own map legend. Hidden entries are left out.
 */
export function useGalleryLegends(entries: readonly GalleryEntry[]): ReadonlyMap<string, GalleryLegend> {
  const wanted = useMemo(
    () =>
      entries.flatMap((e) =>
        e.choice.visible && e.layer.access.kind === 'wms'
          ? [
              {
                id: e.layer.id,
                label: e.layer.label,
                url: wmsLegendUrl(e.layer.access, e.choice.style),
                retries: e.layer.access.retries,
              },
            ]
          : [],
      ),
    [entries],
  )
  const key = wanted.map((w) => w.url).join('\n')
  const [read, setRead] = useState<ReadonlyMap<string, GalleryLegend>>(new Map())
  useEffect(() => {
    let live = true
    for (const { url, label, retries } of wanted) {
      if (read.has(url)) continue
      loadLegend(url, label, retries).then(
        (legend) => live && setRead((current) => new Map(current).set(url, { state: 'ready', ...legend })),
        (error: unknown) =>
          live &&
          setRead((current) =>
            new Map(current).set(url, {
              state: 'error',
              message: error instanceof Error ? error.message : 'The legend could not be read.',
            }),
          ),
      )
    }
    return () => {
      live = false
    }
    // `read` is only consulted to skip legends already held; reading it again must not start new reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return useMemo(() => {
    const out = new Map<string, GalleryLegend>()
    for (const entry of entries) {
      if (!entry.choice.visible) continue
      const palette = paletteLegend(entry.layer, entry.choice.style)
      if (palette) {
        out.set(entry.layer.id, palette)
        continue
      }
      const url = wanted.find((w) => w.id === entry.layer.id)?.url
      out.set(entry.layer.id, (url && read.get(url)) || { state: 'loading' })
    }
    return out
  }, [entries, wanted, read])
}

export function useGalleryLegend(layer: GalleryLayer, style: string, enabled: boolean): GalleryLegend {
  const access = layer.access
  const url = access.kind === 'wms' ? wmsLegendUrl(access, style) : null
  const retries = access.kind === 'wms' ? (access.retries ?? 0) : 0
  const [read, setRead] = useState<{ url: string; legend: GalleryLegend } | null>(null)
  useEffect(() => {
    if (!url || !enabled) return
    let live = true
    loadLegend(url, layer.label, retries).then(
      (legend) => live && setRead({ url, legend: { state: 'ready', ...legend } }),
      (error: unknown) =>
        live &&
        setRead({
          url,
          legend: { state: 'error', message: error instanceof Error ? error.message : 'The legend could not be read.' },
        }),
    )
    return () => {
      live = false
    }
  }, [url, enabled, layer.label, retries])
  const palette = paletteLegend(layer, style)
  if (palette) return palette
  return read && read.url === url ? read.legend : { state: 'loading' }
}
