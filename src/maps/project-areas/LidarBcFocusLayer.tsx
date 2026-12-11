/**
 * The focused area's LidarBC tiles, read live with the coverage page's reader (`readProductTiles`),
 * drawn over the area by acquisition year. The area is painted in the gap colour beneath them, so any
 * of it left showing has no listed tile, and the map outside the area is dimmed.
 */
import { useEffect, useMemo, useState } from 'react'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'

import { MapFillLayer } from '@/components/ui/map-layers'
import { fetchJson } from '@/lib/fetchJson'
import { productById, yearColorExpression } from '@/lib/lidar/bcLidarIndex'
import { readProductTiles, type AreaShape } from '@/lib/lidar/lidarBcArea'
import type { AreaExplorerFocusDef } from '@/lib/projectAreaExplorer'

import { outlineShape, outsideMask } from './focusShapes'

export { yearColour } from './focusShapes'

export const FOCUS_GAP_COLOUR = '#dc2626'

/** `fetch` called unbound: the browser's refuses any `this` but the window. */
const fetcher: typeof fetch = (input, init) => fetch(input, init)

export interface FocusTilesState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  tiles: number
  years: number[]
  truncated: boolean
  error: string
}

const IDLE: FocusTilesState = { status: 'idle', tiles: 0, years: [], truncated: false, error: '' }

interface FocusAnswer {
  key: string
  shape: AreaShape
  state: FocusTilesState
  tiles: FeatureCollection
}

/**
 * The tiles under a focused area. `key` names the area; `drawn` is its outline as the map draws it,
 * and `outlineUrl` (when the package gives one) its full outline, read first so the tiles and the
 * gap are measured against the area itself rather than a simplified drawing.
 */
export function useFocusTiles(
  focus: AreaExplorerFocusDef | undefined,
  key: string | null,
  drawn: AreaShape | null,
  outlineUrl: string | null,
) {
  const [answer, setAnswer] = useState<FocusAnswer | null>(null)
  useEffect(() => {
    if (!focus || !key || !drawn) return
    const abort = new AbortController()
    const product = productById(focus.product)!
    const outline = outlineUrl
      ? fetchJson<FeatureCollection>(outlineUrl, abort.signal).then((collection) => {
          const shape = outlineShape(collection)
          if (!shape) throw new Error("The area's outline could not be read.")
          return shape
        })
      : Promise.resolve(drawn)
    outline
      .then(async (shape) => {
        const read = await readProductTiles(product, shape, fetcher, abort.signal)
        const years = [...new Set(read.tiles.map((t) => Number(t.properties.year)))].sort((a, b) => a - b)
        setAnswer({
          key,
          shape,
          state: { status: 'ready', tiles: read.tiles.length, years, truncated: read.truncated, error: '' },
          tiles: { type: 'FeatureCollection', features: read.tiles },
        })
      })
      .catch((error: unknown) => {
        if (abort.signal.aborted) return
        setAnswer({
          key,
          shape: drawn,
          state: {
            ...IDLE,
            status: 'error',
            error: error instanceof Error ? error.message : 'The LidarBC index could not be read.',
          },
          tiles: { type: 'FeatureCollection', features: [] },
        })
      })
    return () => abort.abort()
  }, [focus, key, drawn, outlineUrl])
  // An answer for another area is never shown: while the next is read, the drawn outline stands in.
  if (!focus || !key || !drawn) return { state: IDLE, shape: null, tiles: null }
  if (answer?.key !== key) return { state: { ...IDLE, status: 'loading' as const }, shape: drawn, tiles: null }
  return { state: answer.state, shape: answer.shape, tiles: answer.tiles }
}

export function LidarBcFocusLayer({ shape, tiles }: { shape: AreaShape; tiles: FeatureCollection | null }) {
  const area = useMemo<FeatureCollection<Polygon | MultiPolygon>>(
    () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: shape }] }),
    [shape],
  )
  const mask = useMemo<FeatureCollection>(
    () => ({ type: 'FeatureCollection', features: [outsideMask(shape)] }),
    [shape],
  )
  return (
    <>
      {/* The gap is painted only once the tiles are read: before then the whole area would read as one. */}
      {tiles && (
        <MapFillLayer
          layerOrder={20}
          data={area}
          fillColor={FOCUS_GAP_COLOUR}
          fillOpacity={0.55}
          lineOpacity={0}
          interactive={false}
        />
      )}
      {tiles && (
        <MapFillLayer
          layerOrder={21}
          data={tiles}
          fillColor={yearColorExpression('year')}
          fillOpacity={0.92}
          lineColor="#0f172a"
          lineWidth={0.4}
          lineOpacity={0.35}
          interactive={false}
        />
      )}
      <MapFillLayer
        layerOrder={22}
        data={mask}
        fillColor="#0f172a"
        fillOpacity={0.45}
        lineOpacity={0}
        interactive={false}
      />
      <MapFillLayer
        layerOrder={23}
        data={area}
        fillColor="#000000"
        fillOpacity={0}
        lineColor="#0f172a"
        lineWidth={2}
        lineOpacity={0.9}
        interactive={false}
      />
    </>
  )
}
