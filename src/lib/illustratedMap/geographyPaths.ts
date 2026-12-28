/**
 * The geographic map's three large paths (all land, BC's land, the coastal coverage), 3.4 MB of the
 * geography. They are a file of their own (`geography-paths.generated.json`, written by
 * `build-geographic-map.py`) so the page and the drawing worker share one download: each used to
 * bundle its own copy of the whole geography, about 1.4 MB gzip a time. The rest of the geography
 * (projection, roads, places, counts) is small and still bundled with each.
 *
 * Load them once with `loadGeographyPaths` (`geographyPathsLoad.ts`, the browser's fetch) before
 * anything draws the geographic map; tests and scripts set them from disk with `setGeographyPaths`.
 *
 * No DOM and no network.
 */
import type PathsFile from './geography-paths.generated.json'

export type GeographyPaths = typeof PathsFile

let current: GeographyPaths | null = null

/** Gives the paths, read from the file or the fetch. */
export function setGeographyPaths(paths: GeographyPaths) {
  current = paths
}

/** Whether the paths are here yet. */
export const geographyPathsLoaded = () => current !== null

/** The paths; throws before they are loaded, so a caller that forgot to wait fails loudly. */
export function geographyPaths(): GeographyPaths {
  if (!current) throw new Error('The map’s geography is still loading.')
  return current
}
