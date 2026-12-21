import { readFileSync } from 'node:fs'
import { fromArrayBuffer } from 'geotiff'
import { describe, expect, it } from 'vitest'
import {
  classBalance,
  sieveChanges,
  tallyCodes,
  transitionCode,
  transitionCodes,
  transitionSummary,
  treeChange,
} from './transition'

/** drift's bundled reach (`inst/extdata/example_2017.tif`, `example_2023.tif`; IO LULC, CC BY 4.0). */
async function readExample(year: number) {
  const bytes = readFileSync(new URL(`./fixtures/drift_example_${year}.tif`, import.meta.url))
  const tiff = await fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  const image = await tiff.getImage()
  const [cells] = (await image.readRasters()) as unknown as [Uint8Array]
  return { cells, nodata: image.getGDALNoData(), width: image.getWidth(), height: image.getHeight() }
}

describe('transition summary', () => {
  it("reproduces drift's README table for its bundled reach, 2017 to 2023", async () => {
    const from = await readExample(2017)
    const to = await readExample(2023)
    const counts = tallyCodes(transitionCodes(from.cells, to.cells, from.nodata))
    const rows = transitionSummary(counts, 100)
    // drift README: head(change$summary, 6)
    expect(rows.slice(0, 6).map((r) => [r.fromClass, r.toClass, r.cells, r.area, r.pct])).toEqual([
      ['Trees', 'Trees', 4918, 49.18, 39.95],
      ['Rangeland', 'Rangeland', 3026, 30.26, 24.58],
      ['Trees', 'Rangeland', 2111, 21.11, 17.15],
      ['Crops', 'Rangeland', 998, 9.98, 8.11],
      ['Water', 'Water', 938, 9.38, 7.62],
      ['Trees', 'Water', 98, 0.98, 0.8],
    ])
    // "34 of the 123 ha mapped changed class".
    const change = treeChange(counts, 100)
    expect(Math.round(change.totalHa)).toBe(123)
    expect(Math.round(change.changedHa)).toBe(34)
  })

  it('counts tree loss and gain the way stac-floodplains-bc publishes them', () => {
    const counts = tallyCodes([2002, 2011, 2011, 2001, 11002, 5005, 2000, -1], { nodata: -1 })
    const change = treeChange(counts, 100)
    expect(change.lossHa).toBeCloseTo(0.04) // to Rangeland ×2, Water, No Data
    expect(change.gainHa).toBeCloseTo(0.01)
    expect(change.netHa).toBeCloseTo(-0.03)
    const trees = classBalance(counts, 100).find((r) => r.name === 'Trees')!
    expect(trees.fromHa).toBeCloseTo(0.05)
    expect(trees.toHa).toBeCloseTo(0.02)
  })

  it("drops changed patches under drift's patch_area_min, never stable cells", () => {
    // 4 × 3: a 2-cell change patch and a lone changed cell; the rest unchanged.
    const c = transitionCode(2, 11),
      s = transitionCode(2, 2)
    const codes = Float64Array.from([c, c, s, s, s, s, s, c, s, s, s, s])
    expect(sieveChanges(codes, 4, 3, 100, 250)).toBe(3)
    expect([...codes].filter((v) => v === s)).toHaveLength(9)
    const kept = Float64Array.from([c, c, s, s, s, s, s, c, s, s, s, s])
    expect(sieveChanges(kept, 4, 3, 100, 150)).toBe(1)
  })
})
