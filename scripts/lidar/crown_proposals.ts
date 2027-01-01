/** Use the PGMaps baseline so the full-resolution searches can exclude existing peaks. */
import { readFileSync } from 'node:fs'
import { binaryGrid } from '../../src/lib/geo/observationGrid'
import { reconstructCrowns } from '../../src/lib/forestry/crowns'
const { trees, ground, canopy } = JSON.parse(readFileSync(0, 'utf8'))
const size = Math.sqrt(Buffer.from(canopy, 'base64').length / 2)
const baseline = reconstructCrowns({
  trees,
  ground: binaryGrid(ground, (size + 1) ** 2, 'short'),
  canopy: binaryGrid(canopy, size ** 2, 'short'),
})
process.stdout.write(JSON.stringify(baseline.map(([x, y]) => [x, y])))
