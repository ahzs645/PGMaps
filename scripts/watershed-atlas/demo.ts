/** Deterministic road-fill experiment. No consultant DEM or invented geographic coordinates. */
import assert from 'node:assert/strict'
import { upstreamMask } from '../../src/lib/watershed/catchments'
import { downstream, routeSurface } from '../../src/lib/watershed/flow'
import { cutCrossings, streamMask, type CrossingEdit } from '../../src/lib/watershed/conditioning'

const width = 360,
  height = 320
const grid = {
  width,
  height,
  origin: [0.5, height - 0.5] as [number, number],
  cellM: 1,
  values: Float64Array.from({ length: width * height }, (_, i) => {
    const row = Math.floor(i / width),
      x = (i % width) - 179.5
    const valley = 100 - row * 0.12 + Math.abs(x) * 0.085 + Math.cos(row / 9) * Math.abs(x) * 0.009
    return row >= 206 && row < 214 ? 84 - x * 0.045 : valley
  }),
}
const edit: CrossingEdit = {
  id: 'training',
  source: 'interpreted',
  line: [
    [180, 116],
    [180, 104],
  ],
  downstreamM: grid.values[216 * width + 180],
}
const cut = cutCrossings(grid, [edit])
const before = routeSurface(grid),
  after = routeSurface(cut)
const points = (mask: Uint8Array) =>
  Array.from(mask.keys())
    .filter((i) => mask[i])
    .map((i) => [i % width, Math.floor(i / width)])
function scenario({ directions: dirs, accumulation: areaM2 }: ReturnType<typeof routeSurface>) {
  let cell = 200 * width + 180
  while (cell >= 0 && Math.floor(cell / width) < 210) cell = downstream(dirs, width, cell)
  const outlet = 310 * width + 179
  const catchment = upstreamMask(grid, dirs, outlet)
  assert.equal(
    catchment.reduce((a, b) => a + b, 0),
    areaM2[outlet],
  )
  const fine = streamMask(areaM2, 1, 1000),
    coarse = streamMask(areaM2, 1, 20000)
  assert(coarse.every((x, i) => !x || fine[i]))
  return {
    roadColumn: cell < 0 ? null : cell % width,
    areaHa: areaM2[outlet] / 10000,
    fine: points(fine),
    coarse: points(coarse),
  }
}
const raw = scenario(before),
  corrected = scenario(after)
assert(raw.roadColumn === null || Math.abs(raw.roadColumn - 180) > 2)
assert(corrected.roadColumn !== null && Math.abs(corrected.roadColumn - 180) <= 2)
assert(corrected.fine.length > corrected.coarse.length && corrected.coarse.length > 0)
console.log(JSON.stringify({ synthetic: true, width, height, edit, raw, corrected }))
