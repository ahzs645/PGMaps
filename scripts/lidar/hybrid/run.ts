import { readFileSync } from 'node:fs'
import { buck, exampleSorts, type Product } from '../../../src/lib/forestry/timberVolume/taper/bucking'
import { treeVolume, type TreeVolumeInput } from '../../../src/lib/forestry/timberVolume/taper/treeVolume'
const mode = process.argv[2]
const input = JSON.parse(readFileSync(0, 'utf8'))
const trees: TreeVolumeInput[] = mode === 'custom' ? input.inputs : input
const sorts: readonly Product[] =
  mode === 'custom' ? input.schedule : mode === 'short' ? exampleSorts.slice(1) : exampleSorts
if (!Array.isArray(sorts) || !sorts.length) throw Error('Supply at least one log sort')
process.stdout.write(JSON.stringify(trees.map((t) => (mode === 'volume' ? treeVolume(t) : buck(t, sorts)))))
