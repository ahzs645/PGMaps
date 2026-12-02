/**
 * For tests and Node scripts: the geography's large paths set from disk (the page fetches them,
 * `geographyPathsLoad.ts`), and the geography with its paths back in place, as one object. Importing
 * this module sets the paths.
 */
import data from './geography.generated.json'
import paths from './geography-paths.generated.json'
import { setGeographyPaths } from './geographyPaths'

setGeographyPaths(paths)

export const geographyWithPaths = {
  ...data,
  land: { ...data.land, d: paths.land },
  bcLand: { ...data.bcLand, d: paths.bcLand },
  coastalCoverage: { ...data.coastalCoverage, d: paths.coastalCoverage },
}
