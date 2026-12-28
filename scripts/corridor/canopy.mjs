import console from 'node:console'
import process from 'node:process'
import { readFileSync, writeFileSync } from 'node:fs'
import { canopySamples } from '@pgmaps/geo-toolkit/calculations/canopy'

const [input, output] = process.argv.slice(2)
if (!output) throw Error('Usage: node canopy.mjs strip.json canopy.json')
const { file, half, surface, points } = JSON.parse(readFileSync(input, 'utf8'))
const options = { cell: 6, minHeight: 4, minReturns: 15 }
const exclusion = 18
if (half <= exclusion) throw Error('Crop a wider strip for the canopy')

// First echoes of multiple returns provide evidence of a porous surface.
// Mask the line and support footprint. Never use a fitted gap as a tree.
function* foliage() {
  for (const [x, y, z, ground, multi] of points) {
    if (multi === 1 && Math.abs(y) > exclusion) yield { x, y, z, ground, vegetation: true }
  }
}
const samples = canopySamples(foliage(), options)
const crowns = samples.map(({ x, y, height, count }) => {
  const i = Math.min(Math.floor(x), surface.length - 2)
  function coord(dim) {
    function row(j) {
      const mid = surface[j][1][dim]
      return mid + ((surface[j][y > 0 ? 2 : 0][dim] - mid) * Math.abs(y)) / half
    }
    return Number((row(i) + (row(i + 1) - row(i)) * (x - i)).toFixed(7))
  }
  return [coord(0), coord(1), Number(height.toFixed(1)), count]
})
writeFileSync(output, JSON.stringify({ file, half, exclusion, ...options, crowns }) + '\n')
console.log(crowns.length, 'canopy cells')
