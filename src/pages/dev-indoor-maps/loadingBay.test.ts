import { readFileSync } from 'node:fs'
import { decodeOpenIndoorDrawing } from '@pgmaps/geo-toolkit/indoor'
import { gunzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { withLoadingBay } from './loadingBay'

const shell = decodeOpenIndoorDrawing(
  gunzipSync(new Uint8Array(readFileSync(new URL('campus-exterior.bin', import.meta.url)))),
)
const dressed = withLoadingBay(shell)
const added = dressed.positions.subarray(shell.positions.length)
/** Metres to the south along Building 03's wall, metres out to the car park, and metres above Floor 1. */
const places = Array.from({ length: added.length / 3 }, (_, i) => {
  const [x, z] = [added[3 * i] - 74.25, added[3 * i + 2] - 116.98]
  return [0.279 * x + 0.96 * z, 0.96 * x - 0.279 * z, added[3 * i + 1]]
})

describe('The loading bay of Distribution Services', () => {
  it('leaves the rest of the building as it was', () => {
    const more = dressed.indices.length - shell.indices.length
    expect(dressed.positions.subarray(0, shell.positions.length)).toEqual(shell.positions)
    expect(dressed.indices.subarray(0, shell.common)).toEqual(shell.indices.subarray(0, shell.common))
    expect(dressed.indices.subarray(shell.common + more)).toEqual(shell.indices.subarray(shell.common))
    expect([dressed.common - shell.common, dressed.solidEnd - shell.solidEnd]).toEqual([more, more])
    for (const i of dressed.indices.subarray(shell.common, dressed.common))
      expect(i).toBeGreaterThanOrEqual(shell.positions.length / 3)
  })

  it('stays between its back wall and the front of its canopy, under the canopy’s top', () => {
    for (const [along, out, up] of places) {
      expect(along).toBeGreaterThan(-3.6)
      expect(along).toBeLessThan(12.1)
      expect(out).toBeGreaterThan(-9.5)
      expect(out).toBeLessThan(0.5)
      expect(up).toBeLessThan(4.5)
    }
  })
})
