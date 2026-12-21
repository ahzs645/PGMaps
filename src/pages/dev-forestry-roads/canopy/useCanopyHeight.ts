/**
 * The plan's Meta CHM v2 layer, as its card reads it: the tiles' progress and failures in the view
 * (the tiles themselves are MapLibre's, `chmTileProtocol.ts`), the cell size and imagery years of the
 * view at rest and, on request, the active road's corridor at full resolution. The maths is
 * `src/lib/forestry/canopy/`; the reads are atoms (`state/canopy.ts`).
 */
import { useAtomSet, useAtomValue } from '@effect/atom-react'
import * as Option from 'effect/Option'
import { Atom, AsyncResult } from 'effect/reactivity'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { chmTileCellM, chmTilesIn, CHM_TILE_MAX_ZOOM } from '@/lib/forestry/canopy/chmTiles'
import type { CorridorStation } from '@/lib/forestry/canopy/corridor'
import {
  canopyCorridorAtom,
  canopyDatesAskAtom,
  canopyDatesAtom,
  corridorReadAtom,
  type CanopyCorridor,
  type CanopyDates,
} from '../state/canopy'
import { chmTileStatus } from './chmTileProtocol'
import type { CanopyView } from './useCanopyView'

/** The card shows "loading" only once tiles have been reading this long, and drops it this long after. */
export const CANOPY_LOADING_HOLD_MS = 250

export type { CanopyCorridor, CanopyDates } from '../state/canopy'

/** An imagery span as years: `2016–2020`, or one year. */
export const canopyYears = (d: Pick<CanopyDates, 'from' | 'to'>) => {
  const [a, b] = [d.from.slice(0, 4), d.to.slice(0, 4)]
  return a === b ? a : `${a}–${b}`
}

export interface CanopyHeightState {
  /** Tiles are being read for the map. */
  loading: boolean
  /** Why tiles of the view at rest could not be read, or null. */
  error: string | null
  /** Ground size of the cells drawn in the view at rest, metres. */
  cellM: number | null
  dates: CanopyDates | null
  corridor: CanopyCorridor | null
  corridorStatus: 'idle' | 'loading' | 'error'
  corridorError: string | null
  readCorridor: () => void
}

/** True once `on` has held for `holdMs`, false once it has been off for `holdMs`: no blink on quick loads. */
function useHeld(on: boolean, holdMs: number) {
  const [held, setHeld] = useState(on)
  useEffect(() => {
    if (on === held) return
    const timer = setTimeout(() => setHeld(on), holdMs)
    return () => clearTimeout(timer)
  }, [on, held, holdMs])
  return held
}

export function useCanopyHeight({
  visible,
  view,
  stations,
  roadKey,
}: {
  visible: boolean
  /** The view at rest (`useCanopyView`). */
  view: CanopyView
  /** The active road's stations, for the corridor read. */
  stations: readonly CorridorStation[]
  /** Changes whenever the road's stations do. */
  roadKey: string
}): CanopyHeightState {
  const tiles = useSyncExternalStore(chmTileStatus.subscribe, chmTileStatus.get)
  const loading = useHeld(visible && tiles.reading > 0, CANOPY_LOADING_HOLD_MS)
  const { bounds, zoom } = view
  const boundsKey = bounds?.join(',') ?? ''

  // The tiles MapLibre draws a view at rest with: its rounded zoom, overzoomed past the files' finest.
  const tileZoom = zoom === null ? null : Math.min(Math.round(zoom), CHM_TILE_MAX_ZOOM)
  const inView = useMemo(
    () => (bounds && tileZoom !== null ? new Set(chmTilesIn(bounds, tileZoom)) : new Set<string>()),
    // `bounds` is keyed by `boundsKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [boundsKey, tileZoom],
  )
  let failedInView = 0
  let reason: string | null = null
  for (const [key, why] of tiles.failed)
    if (inView.has(key)) {
      failedInView++
      reason ??= why
    }
  const error =
    visible && failedInView
      ? `${failedInView} canopy ${failedInView === 1 ? 'tile' : 'tiles'} in view could not be read: ${reason}`
      : null
  const cellM = bounds && tileZoom !== null ? chmTileCellM(tileZoom, (bounds[1] + bounds[3]) / 2) : null

  // The imagery years of the view at rest, read while the layer shows; the last ones stay meanwhile.
  const setDatesAsk = useAtomSet(canopyDatesAskAtom)
  useLayoutEffect(() => {
    if (visible && bounds) setDatesAsk({ bounds, key: boundsKey })
    // `bounds` is keyed by `boundsKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, boundsKey, setDatesAsk])
  const dates = Option.getOrNull(AsyncResult.value(useAtomValue(canopyDatesAtom)))

  // A corridor read belongs to the road it was read for. It is asked for on a click and read while the
  // layer shows: hiding the layer interrupts it, and showing it again reads it again.
  const read = useAtomValue(corridorReadAtom)
  const runCorridor = useAtomSet(canopyCorridorAtom)
  const latest = useRef({ stations, roadKey })
  latest.current = { stations, roadKey }
  const [readFor, setReadFor] = useState<string | null>(null)
  const readCorridor = useCallback(() => setReadFor(latest.current.roadKey), [])
  useEffect(() => {
    if (!visible || readFor === null || readFor !== latest.current.roadKey) return
    const { stations: road, roadKey: key } = latest.current
    if (road.length < 2) return
    runCorridor({ key, stations: road })
    return () => runCorridor(Atom.Interrupt)
  }, [visible, readFor, runCorridor])
  if (
    readFor !== null &&
    (read.status === 'done' ? read.corridor.key : read.status === 'error' ? read.key : null) === readFor
  )
    setReadFor(null)
  const corridor = read.status === 'done' && read.corridor.key === roadKey ? read.corridor : null
  const corridorStatus: CanopyHeightState['corridorStatus'] =
    read.status === 'loading' && read.key === roadKey
      ? 'loading'
      : read.status === 'error' && read.key === roadKey
        ? 'error'
        : 'idle'
  const corridorError = read.status === 'error' && read.key === roadKey ? read.message : null

  return {
    loading: visible && loading,
    error,
    cellM: visible ? cellM : null,
    dates,
    corridor,
    corridorStatus,
    corridorError,
    readCorridor,
  }
}
