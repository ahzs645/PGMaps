/**
 * The focused area's LidarBC tiles, read live with the coverage page's reader (`readProductTiles`),
 * drawn over the area by acquisition year or stated density, with the map outside the area dimmed.
 * Where the package asks for it (`focus.flown`) the ground is cut by LidarBC's acquisition footprints:
 * ground no tile lists is hatched amber where it was flown and red where no footprint reaches, and the
 * `flights` view colours all of it by its newest flight, hatched where nothing is listed from that
 * flight. When the footprints cannot be read the whole gap is red under its own label, and the legend
 * says so. `FocusLegend.tsx` is its legend.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'

import { MapFillLayer } from '@/components/ui/map-layers'
import { mapPopupHtml, mapTooltipHtml } from '@/components/ui/map-tooltip-card'
import { fetchJson } from '@/lib/fetchJson'
import { productById, yearColorExpression } from '@/lib/lidar/bcLidarIndex'
import { readProductTiles, type AreaShape } from '@/lib/lidar/lidarBcArea'
import { readFootprints } from '@/lib/lidar/lidarBcFootprints'
import type { AreaExplorerFocusDef, AreaExplorerFocusView } from '@/lib/projectAreaExplorer'

import { HatchFill } from './AreaHatchLayer'
import { FocusFrame } from './FocusFrame'
import { densityColourExpression, groundCollection, outlineShape, pieceRows } from './focusShapes'
import type { FocusGround } from './focusShapes'

export const FOCUS_GAP_COLOUR = '#dc2626'
/** The amber of the overview's flown classes, tinted under the hatch. */
export const FOCUS_FLOWN_COLOUR = '#f59e0b'
export const FOCUS_FLOWN_TINT = 0.3
/** Over the year colours, which hold the amber. */
export const FOCUS_UNLISTED_HATCH = '#ffffff'

/** `fetch` called unbound: the browser's refuses any `this` but the window. */
const fetcher: typeof fetch = (input, init) => fetch(input, init)

export interface FocusTilesState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  tiles: number
  years: number[]
  truncated: boolean
  error: string
  /** The area cut by flights and tiles; `null` when it was not asked for or could not be read. */
  ground: FocusGround | null
  groundError: boolean
}

const IDLE: FocusTilesState = {
  status: 'idle',
  tiles: 0,
  years: [],
  truncated: false,
  error: '',
  ground: null,
  groundError: false,
}

interface FocusAnswer {
  key: string
  shape: AreaShape
  state: FocusTilesState
  /** `null` when the tiles could not be read, so nothing is painted as a gap. */
  tiles: FeatureCollection | null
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
        // A cut tile list would count listed ground as a gap, so it is not cut.
        const footprints = focus.flown
          ? readFootprints(shape, fetcher, abort.signal).catch(() => null)
          : Promise.resolve(null)
        const read = await readProductTiles(product, shape, fetcher, abort.signal)
        const flownOver = read.truncated ? null : await footprints
        const ground = flownOver
          ? await import('./focusGround')
              .then(({ focusGround }) =>
                focusGround(
                  shape,
                  read.tiles.map(({ geometry, properties: { year, density } }) => ({
                    shape: geometry,
                    year: Number(year),
                    density: typeof density === 'number' ? density : null,
                  })),
                  flownOver,
                ),
              )
              .catch(() => null)
          : null
        if (abort.signal.aborted) return
        const years = [...new Set(read.tiles.map((t) => Number(t.properties.year)))].sort((a, b) => a - b)
        setAnswer({
          key,
          shape,
          state: {
            status: 'ready',
            tiles: read.tiles.length,
            years,
            truncated: read.truncated,
            error: '',
            ground,
            groundError: Boolean(focus.flown) && !ground,
          },
          // The newest on top where years overlap.
          tiles: {
            type: 'FeatureCollection',
            features: [...read.tiles].sort((a, b) => Number(a.properties.year) - Number(b.properties.year)),
          },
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
          tiles: null,
        })
      })
    return () => abort.abort()
  }, [focus, key, drawn, outlineUrl])
  // An answer for another area is never shown: while the next is read, the drawn outline stands in.
  if (!focus || !key || !drawn) return { state: IDLE, shape: null, tiles: null }
  if (answer?.key !== key) return { state: { ...IDLE, status: 'loading' as const }, shape: drawn, tiles: null }
  return { state: answer.state, shape: answer.shape, tiles: answer.tiles }
}

const inState = (value: string) => ['==', ['get', 'state'], value]
const FLOWN = inState('flown')
const UNFLOWN = inState('none')
const ANY_FLIGHT = ['!=', ['get', 'state'], 'none']
const UNLISTED = ['get', 'unlisted']

export function LidarBcFocusLayer({
  name,
  shape,
  tiles,
  ground,
  view,
}: {
  name: string
  shape: AreaShape
  tiles: FeatureCollection | null
  ground: FocusGround | null
  view: AreaExplorerFocusView
}) {
  const area = useMemo<FeatureCollection<Polygon | MultiPolygon>>(
    () => ({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: shape }] }),
    [shape],
  )
  const pieces = useMemo(() => ground && groundCollection(ground), [ground])
  const spot = useCallback(
    ({ id }: Record<string, unknown>) => {
      const piece = ground?.pieces[Number(id)]
      return piece ? { title: name, rows: pieceRows(piece) } : null
    },
    [ground, name],
  )
  const flights = view === 'flights' && pieces
  return (
    <>
      {/* The gap is painted only once the tiles are read: before then the whole area would read as one.
          Uncut, the whole area is painted and the tiles cover what they list. */}
      {tiles && (
        <MapFillLayer
          key={pieces ? 'cut' : 'whole'}
          layerOrder={20}
          data={pieces ?? area}
          fillColor={FOCUS_GAP_COLOUR}
          fillOpacity={0.55}
          lineOpacity={0}
          filter={(pieces ? UNFLOWN : null) as never}
          interactive={false}
        />
      )}
      {pieces && !flights && (
        <>
          <MapFillLayer
            layerOrder={20}
            data={pieces}
            fillColor={FOCUS_FLOWN_COLOUR}
            fillOpacity={FOCUS_FLOWN_TINT}
            lineOpacity={0}
            filter={FLOWN as never}
            interactive={false}
          />
          <HatchFill color={FOCUS_FLOWN_COLOUR} data={pieces} layerOrder={20} filter={FLOWN} />
        </>
      )}
      {flights && (
        <>
          <MapFillLayer
            layerOrder={21}
            data={flights}
            fillColor={yearColorExpression('flight')}
            fillOpacity={0.92}
            lineOpacity={0}
            filter={ANY_FLIGHT as never}
            interactive={false}
          />
          <HatchFill color={FOCUS_UNLISTED_HATCH} data={flights} layerOrder={21} filter={UNLISTED} />
        </>
      )}
      {tiles && !flights && (
        <MapFillLayer
          layerOrder={21}
          data={tiles}
          fillColor={view === 'density' ? densityColourExpression : yearColorExpression('year')}
          fillOpacity={0.92}
          lineColor="#0f172a"
          lineWidth={0.4}
          lineOpacity={0.35}
          interactive={false}
        />
      )}
      <FocusFrame shape={shape} />
      {/* Drawn clear, for the card on hover and, where there is no pointer to hover, on a tap. */}
      {pieces && (
        <MapFillLayer
          layerOrder={24}
          data={pieces}
          fillColor="#000000"
          fillOpacity={0}
          lineOpacity={0}
          hoverHtml={(piece) => {
            const card = spot(piece)
            return card && mapTooltipHtml(card)
          }}
          clickHtml={(piece) => {
            const card = spot(piece)
            return card && mapPopupHtml(card)
          }}
        />
      )}
    </>
  )
}
