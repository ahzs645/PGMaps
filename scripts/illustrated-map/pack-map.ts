/**
 * Pack a map that is one HTML file as a map package for the illustrated map workshop:
 *
 *   npx tsx scripts/illustrated-map/pack-map.ts map.html out.pgmaps-map.zip --name="…" [--description="…"] [--credits="…"]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { writeMapPackage } from '../../src/lib/illustratedMap/mapPackage'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { name: { type: 'string' }, description: { type: 'string' }, credits: { type: 'string' } },
})
const [from, to] = positionals
if (!from || !to || !values.name) throw new Error('Give the map’s HTML file, the package to write, and --name.')
const zip = await writeMapPackage(
  { name: values.name, description: values.description, credits: values.credits },
  new Uint8Array(readFileSync(from)),
)
writeFileSync(to, zip)
console.log(`${to}: ${(zip.byteLength / 1e6).toFixed(1)} MB`)
