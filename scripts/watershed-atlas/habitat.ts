/** Compare the app's selectors with the independent Shapely selection and published sf attributes. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { habitatClass, sitesInCatchment, summarizeHabitat, type HabitatPiece } from '../../src/lib/watershed/habitat'

type Check =
  | {
      boundary: GeoJSON.Polygon
      sites: { id: string; status: string; geometry: GeoJSON.MultiPoint }[]
      expected: Record<string, string>
    }
  | {
      pieces: (HabitatPiece & { expected: string | null })[]
      km: Record<string, number>
      streams: number
      classified: number
    }
const input: Check = JSON.parse(readFileSync(0, 'utf8'))
if ('boundary' in input) {
  const selected = sitesInCatchment(input.boundary, input.sites)
  assert.equal(selected.length, Object.keys(input.expected).length)
  assert.deepEqual(Object.fromEntries(selected.map((site) => [site.id, site.status])), input.expected)
} else {
  for (const piece of input.pieces) assert.equal(habitatClass(piece), piece.expected, piece.streamId)
  const totals = summarizeHabitat(input.pieces)
  assert.equal(totals.streams, input.streams)
  assert.equal(totals.habitatStreams, input.classified)
  for (const [label, m] of Object.entries(totals.lengthM)) assert(Math.abs(m / 1000 - input.km[label]) < 1e-8, label)
}
