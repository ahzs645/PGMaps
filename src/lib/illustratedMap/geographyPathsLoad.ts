/**
 * Fetches the geographic map's large paths once (`geographyPaths.ts`). The page and the drawing
 * worker import the same hashed asset URL, so the second fetch is the browser's or the service
 * worker's cached copy, never a second download. Browser only.
 */
import pathsUrl from './geography-paths.generated.json?url'
import { geographyPathsLoaded, setGeographyPaths, type GeographyPaths } from './geographyPaths'

let loading: Promise<void> | null = null

/** Loads the paths if they are not here yet; a failed load can be tried again. */
export function loadGeographyPaths(): Promise<void> {
  if (geographyPathsLoaded()) return Promise.resolve()
  loading ??= fetch(pathsUrl)
    .then((response) => {
      if (!response.ok) throw new Error(`The map’s geography could not be loaded (HTTP ${response.status}).`)
      return response.json() as Promise<GeographyPaths>
    })
    .then(setGeographyPaths)
    .catch((error) => {
      loading = null
      throw error
    })
  return loading
}
