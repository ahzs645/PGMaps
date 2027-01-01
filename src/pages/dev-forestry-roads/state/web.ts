/**
 * The road designer's web bindings (`docs/state-atoms.md`, **Portable atoms and their bindings**):
 * the browser's capabilities, given to the portable atoms in `state/` through `ToolState`'s initial
 * values (`roadDesignerBindings`). Everything else in `state/` is portable.
 *
 * Keep each `new Worker(new URL('…', import.meta.url))` written out here: Vite finds workers only by
 * that literal. The cable-layout worker is the exception: it is `cableLayoutClient.ts`'s, the one place
 * its WASM loads.
 */
import { CHM_CORRIDOR_MAX_PIXELS, type ChmTileDates } from '@/lib/forestry/canopy/chmView'
import { readMetaChm } from '@/lib/forestry/canopy/metaChm'
import { analyzeCableLayout, searchCableLayout } from '../cableLayout/cableLayoutClient'
import { openChmTiff } from '../canopy/chmFiles'
import { loadProvincialSources } from '../bcStreamData'
import { provincialReaderAtom } from './provincialStreams'
import { loadRegionalTerrain } from '../terrain'
import { cableLayoutClientAtom, type CableLayoutClient } from './cableLayout'
import { canopyReaderAtom, type CanopyReader } from './canopy'
import { preferenceStorageAtom, type PreferenceStorage } from './preferences'
import { regionalLoaderAtom, type RegionalLoader } from './regionalGround'

/** `localStorage`, read and written at the time of each call, so a browser that refuses still opens. */
const browserPreferences: PreferenceStorage = {
  read: (key) => localStorage.getItem(key),
  write: (key, text) => localStorage.setItem(key, text),
  remove: (key) => localStorage.removeItem(key),
}

/** The regional DEM, read tile by tile from the network (`terrain.ts`). */
const regionalLoader: RegionalLoader = {
  load: (box, signal) => loadRegionalTerrain([...box] as Parameters<typeof loadRegionalTerrain>[0], signal),
}

/** The cable-layout worker: a fresh worker each call, terminated when it settles or its signal aborts. */
const cableLayoutClient: CableLayoutClient = {
  search: (input, options) => searchCableLayout(input, options),
  analyze: (input, layout, options) => analyzeCableLayout(input, layout, options),
}

let datesTable: Promise<ChmTileDates> | null = null

/** Meta CHM v2: the imagery dates of every BC tile (bundled, loaded once a page) and a box at full resolution. */
const canopyReader: CanopyReader = {
  dates: () =>
    (datesTable ??= import('@/lib/forestry/canopy/metaChmDates.bc.generated.json').then(
      (m) => m.default as unknown as ChmTileDates,
    )),
  corridor: (box) => readMetaChm(box, openChmTiff, { overview: 0, maxPixels: CHM_CORRIDOR_MAX_PIXELS }),
}

/** The browser's capabilities, as `ToolState`'s initial values. */
export const roadDesignerBindings = [
  [preferenceStorageAtom, browserPreferences],
  [regionalLoaderAtom, regionalLoader],
  [provincialReaderAtom, { load: loadProvincialSources }],
  [cableLayoutClientAtom, cableLayoutClient],
  [canopyReaderAtom, canopyReader],
] as const
