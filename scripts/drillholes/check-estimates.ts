/**
 * Run with npx tsx scripts/drillholes/check-estimates.ts /path/to/bc-drillholes-package.zip.
 * Reads the user's file locally and prints only aggregate counts. No basemap or DEM requests.
 */
import { readFileSync } from 'node:fs'
import { readPackage } from '../../src/lib/drillholes/package'
import { validatePackage } from '../../src/lib/drillholes/validation'

const path = process.argv[2]
if (!path) throw new Error('Provide the path to the drillhole package zip.')
const { made, inputs, results } = validatePackage(readPackage(readFileSync(path)))
console.log(JSON.stringify({ made, inputs, results }, null, 2))
