/**
 * The timber volume page's web bindings (`docs/state-atoms.md`, **Portable atoms and their
 * bindings**): the browser's cell reader, given to the portable reads through `ToolState`, and the
 * hooks the page reads them with.
 */
import * as Option from 'effect/Option'
import { AsyncResult, Atom } from 'effect/reactivity'
import { useEffect, useMemo } from 'react'
import { rasterDeps } from '@/components/raster-data/rasterDeps'
import type { Shape } from '@/lib/geo/albersOverlay'
import { VOLUME_DENSITY_STYLE } from '@/lib/forestry/timberVolume/densityClasses'
import { rasterSource } from '@/lib/rasterSources/catalogue'
import { readSourceWindows } from '@/lib/rasterSources/read'
import type { RasterSource } from '@/lib/rasterSources/types'
import { shapeBounds } from '@/lib/rasterSources/window'
import { useOwnedRun } from '@/lib/state/web/hooks'
import {
  biomassReadAtom,
  IDLE_WINDOWS,
  rasterReadsAtom,
  windowReaderAtom,
  type WindowReader,
  type WindowsRead,
} from './reads'

/** Cells read for one area from a brought raster or the biomass map. */
export const AREA_MAX_CELLS = 32_000_000

/** A raster source over picked files, in the page's density classes. */
export const fileSource = (name: string): RasterSource => ({
  id: `volume-file:${name}`,
  label: name,
  theme: 'other',
  detail: 'A volume raster you brought',
  page: 'https://pgmaps.ahmadjalil.com/',
  credit: name,
  licence: 'As its owner licenses it',
  access: { kind: 'files' },
  values: { unit: 'm³/ha', type: 'float32' },
  style: VOLUME_DENSITY_STYLE,
})

const windowReader: WindowReader = {
  read: (source, bounds, signal) => {
    if (source.kind === 'biomass') {
      const cci = rasterSource('esa-cci-biomass')
      if (!cci) return Promise.reject(new Error('ESA CCI biomass is not in the catalogue.'))
      return readSourceWindows(cci, bounds, { maxCells: AREA_MAX_CELLS, year: source.year }, rasterDeps(signal))
    }
    return readSourceWindows(
      fileSource(source.name),
      bounds,
      { maxCells: AREA_MAX_CELLS, files: source.files as File[] },
      rasterDeps(signal),
    )
  },
}

/** The browser's reader, as `ToolState`'s initial values. */
export const timberVolumeBindings = [[windowReaderAtom, windowReader]] as const

/** ESA CCI biomass under `shape` for `year`, read again when `key` or the year changes; off when not `enabled`. */
export function useBiomassRead(shape: Shape | null, key: string, year: number, enabled: boolean): WindowsRead {
  const [result, read] = useOwnedRun(biomassReadAtom)
  useEffect(() => {
    if (!shape || !enabled) read(Atom.Reset)
    else read({ key: `${key}|${year}`, bounds: shapeBounds(shape), year })
    // The key names the shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, year])
  return Option.getOrElse(AsyncResult.value(result), () => IDLE_WINDOWS)
}

const NO_READS: Record<string, WindowsRead> = {}

/** Each brought raster under `shape`, by its id, read again when `key` or the rasters change. */
export function useRasterReads(
  shape: Shape | null,
  key: string,
  rasters: ReadonlyArray<{ id: string; name: string; files: readonly File[] }>,
): Record<string, WindowsRead> {
  const [result, read] = useOwnedRun(rasterReadsAtom)
  const rasterKey = useMemo(() => rasters.map((r) => r.id).join(','), [rasters])
  useEffect(() => {
    if (!shape || !rasters.length) read(Atom.Reset)
    else read({ key, bounds: shapeBounds(shape), rasters })
    // The key names the shape, and the ids the rasters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rasterKey])
  return Option.getOrElse(AsyncResult.value(result), () => NO_READS)
}
