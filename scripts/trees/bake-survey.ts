// Bake the TreeGen conifers the lidar walk may draw a surveyed tree as (docs/lidar-walk.md, Trees).
// Usage: TREEGEN_DIR=/path/to/ProcThreeTree node --import tsx scripts/trees/bake-survey.ts
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import type { SprayKind } from '../../src/lib/trees/treeSprays'
import type { PackageSpeciesId } from '../../src/lib/engines/packageSpecies'
import { surveyConiferMesh } from './survey-conifer'

const root = resolve(process.env.TREEGEN_DIR || '.cache/ProcThreeTree')
const revision = 'ffd1b960b3c9f81afe7bac006042e3b5f5ddf658'
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
if (git('rev-parse', 'HEAD') !== revision || git('status', '--porcelain', '--untracked-files=no'))
  throw new Error('Expected clean TreeGen ' + revision)
const treegen = await import(pathToFileURL(resolve(root, 'src/index.js')).href)

// Chosen from twelve conifers at four ages and four seeds: the ten that together come nearest the study's returns.
// Age 0 is TreeGen's own. `like` is the package species with its colours, and what an engine without it draws.
const TREES: [id: string, species: string, age: number, seed: number, spray: SprayKind, like: PackageSpeciesId][] = [
  ['lodgepolePine_80_734', 'Lodgepole Pine', 80, 734, 'pine', 'pine'],
  ['nobleFir_80_21', 'Noble Fir', 80, 21, 'bough', 'fir'],
  ['ponderosaPine_150_21', 'Ponderosa Pine', 150, 21, 'pine', 'ponderosaPine'],
  ['sugarPine_0_88', 'Sugar Pine', 0, 88, 'pine', 'pine'],
  ['subalpineFir_150_734', 'Subalpine Fir', 150, 734, 'bough', 'fir'],
  ['ponderosaPine_250_734', 'Ponderosa Pine', 250, 734, 'pine', 'ponderosaPine'],
  ['jeffreyPine_0_734', 'Jeffrey Pine', 0, 734, 'pine', 'ponderosaPine'],
  ['ponderosaPine_150_88', 'Ponderosa Pine', 150, 88, 'pine', 'ponderosaPine'],
  ['grandFir_250_88', 'Grand Fir', 250, 88, 'bough', 'fir'],
  ['lodgepolePine_80_21', 'Lodgepole Pine', 80, 21, 'pine', 'pine'],
]
const trees = TREES.map(([id, species, age, seed, spray, like]) => ({
  id,
  like,
  ...surveyConiferMesh(treegen, { species, age, seed, spray }),
}))
const file = gzipSync(JSON.stringify({ source: 'TreeGen 2.24.0', revision, trees }), { level: 9 })
writeFileSync(new URL('./survey-trees.json.gz', import.meta.url), file)
for (const { id, indices, bark } of trees) console.log(id, indices.length / 3, 'triangles', bark.length, 'vertices')
console.log((file.length / 1e6).toFixed(2), 'MB')
