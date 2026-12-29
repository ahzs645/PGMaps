/** Use the app's detector and scoring on each half, with the other half as reference. */
import { readFileSync } from 'node:fs'
import { binaryGrid } from '../../src/lib/geo/observationGrid'
import { surveyCrowns, scoreCrowns } from '../../src/lib/forestry/crowns'
import type { Crown } from '../../src/lib/forestry/forestScene'

type Half = { trees: Crown[]; ground: string; canopy: string }
type Row = { site: string; year: number; halves: [Half, Half] }
const rows: Row[] = JSON.parse(readFileSync(process.argv[2], 'utf8'))
console.log('site,year,fold,method,candidates,valid,measured,projected,overlap,iou,recall,precision')
for (const { site, year, halves } of rows) {
  const grids = halves.map(({ canopy, ground, trees }) => ({
    trees,
    ground: binaryGrid(ground, 201 ** 2, 'short'),
    canopy: binaryGrid(canopy, 200 ** 2, 'short'),
  }))
  grids.forEach((train, fold) => {
    const test = grids[1 - fold].canopy.map((z, k) => (train.canopy[k] < 0 ? -1 : z))
    for (const [method, { trees, footprint }] of Object.entries(surveyCrowns(train))) {
      const { valid, high, model, both, iou, recall, precision } = scoreCrowns(test, footprint)
      console.log([site, year, fold, method, trees.length, valid, high, model, both, iou, recall, precision].join(','))
    }
  })
}
