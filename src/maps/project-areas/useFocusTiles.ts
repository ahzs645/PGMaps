import { useEffect, useState } from 'react'
import type { FeatureCollection } from 'geojson'
import { productById } from '@/lib/lidar/bcLidarIndex'
import { readProductTiles, type AreaShape } from '@/lib/lidar/lidarBcArea'
import { readFootprints } from '@/lib/lidar/lidarBcFootprints'
import type { AreaExplorerFocusDef } from '@/lib/projectAreaExplorer'
import { outlineShape } from './focusShapes'
import type { FocusTilesState } from './focusLegendModel'

const IDLE: FocusTilesState = {
  status: 'idle',
  tiles: 0,
  years: [],
  truncated: false,
  error: '',
  ground: null,
  groundError: false,
}
const LOADING: FocusTilesState = { ...IDLE, status: 'loading' }

interface FocusAnswer {
  key: string
  shape: AreaShape
  state: FocusTilesState
  tiles: FeatureCollection | null
}

type GroundCalculator = typeof import('./focusGround').focusGround
export type ReadOutline = (path: string, signal: AbortSignal) => Promise<FeatureCollection>

/** Each request has one full outline, one list of tiles and one cut of the ground.
 * Never infer flight coverage from a partial index or a failed footprint read. */
export async function readFocusedArea(
  focus: AreaExplorerFocusDef,
  drawn: AreaShape,
  outlineUrl: string | null,
  readOutline: ReadOutline,
  signal: AbortSignal,
  fetcher: typeof fetch,
  calculate?: GroundCalculator,
): Promise<Omit<FocusAnswer, 'key'>> {
  const shape = outlineUrl ? outlineShape(await readOutline(outlineUrl, signal)) : drawn
  if (!shape) throw Error("The area's outline could not be read.")
  if (signal.aborted) throw Error('Cancelled')
  const product = productById(focus.product)!
  const footprints = focus.flown ? readFootprints(shape, fetcher, signal).catch(() => null) : Promise.resolve(null)
  const read = await readProductTiles(product, shape, fetcher, signal)
  const flownOver = read.truncated ? null : await footprints
  if (signal.aborted) throw Error('Cancelled')
  let ground: FocusTilesState['ground'] = null
  if (flownOver) {
    try {
      // Vite can lazy-load JSTS. Metro cannot resolve a dynamic import
      // outside apps/mobile, so Field supplies the same function directly.
      const calculateGround = calculate ?? (await import('./focusGround')).focusGround
      if (!signal.aborted)
        ground = calculateGround(
          shape,
          read.tiles.map(({ geometry, properties: { year, density } }) => ({
            shape: geometry,
            year: Number(year),
            density: typeof density === 'number' ? density : null,
          })),
          flownOver,
        )
    } catch {
      // Keep the listed tiles without implying that the remaining ground was not flown.
    }
  }
  if (signal.aborted) throw Error('Cancelled')
  const years = [...new Set(read.tiles.map((t) => Number(t.properties.year)))].sort((a, b) => a - b)
  return {
    shape,
    state: {
      status: 'ready',
      tiles: read.tiles.length,
      years,
      truncated: read.truncated,
      error: '',
      ground,
      groundError: Boolean(focus.flown) && !ground,
      groundIssue: read.truncated
        ? 'The tile index was cut short.'
        : flownOver
          ? 'Could not calculate the flight coverage.'
          : 'Could not read the flight footprints.',
    },
    tiles: {
      type: 'FeatureCollection',
      features: [...read.tiles].sort((a, b) => Number(a.properties.year) - Number(b.properties.year)),
    },
  }
}

// Invoke fetch unbound in the browser. Field passes its native form adapter.
const fetchIndex: typeof fetch = (input, init) => fetch(input, init)
export function useFocusTiles(
  focus: AreaExplorerFocusDef | undefined,
  key: string | null,
  drawn: AreaShape | null,
  outlineUrl: string | null,
  readOutline: ReadOutline,
  fetcher: typeof fetch = fetchIndex,
  calculate?: GroundCalculator,
) {
  const [answer, setAnswer] = useState<FocusAnswer | null>(null)
  useEffect(() => {
    if (!focus || !key || !drawn) return
    const abort = new AbortController()
    void readFocusedArea(focus, drawn, outlineUrl, readOutline, abort.signal, fetcher, calculate)
      .then((data) => {
        if (!abort.signal.aborted) setAnswer({ key, ...data })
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
      .finally(() => abort.abort())
    return () => abort.abort()
  }, [focus, key, drawn, outlineUrl, readOutline, fetcher, calculate])
  if (!focus || !key || !drawn) return { state: IDLE, shape: null, tiles: null }
  if (answer?.key !== key) return { state: LOADING, shape: drawn, tiles: null }
  return { state: answer.state, shape: answer.shape, tiles: answer.tiles }
}
