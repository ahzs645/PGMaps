import { replayPath } from '../testing/replayPath'
import { readFile } from 'node:fs/promises'
import { beforeAll, expect, it } from 'vitest'
import { decodeCloudReplay, MILTON_CLOUD_TIME } from '../imagery/cloudReplay'
import type { SatelliteGrid } from '../imagery/satelliteGrid'
import { sectionImage } from '../storm/section'
import { packVolume, pairedSurface } from '../storm/transfer'
import { DEFAULT_STORM_SETTINGS } from '../storm/types'
import { columnMaximum, sampleRadarColumn } from './cores'
import manifest from './milton-radar.json'
import { pairedScan } from './pair'
import { decodeMiltonRadar } from './replay'
import type { RadarVolume } from './types'

let scans: RadarVolume[]
let tops: SatelliteGrid[]

beforeAll(async () => {
  const radar = await readFile(replayPath('milton-radar.bin'))
  const clouds = await readFile(replayPath('milton-clouds.bin'))
  scans = await decodeMiltonRadar(new Response(new Uint8Array(radar)))
  tops = await decodeCloudReplay(new Response(new Uint8Array(clouds)), MILTON_CLOUD_TIME)
})

it('pairs the first KTBW radial inside each GOES-16 acquisition and preserves both scan windows', () => {
  expect(scans.map((scan) => scan.time.slice(11))).toEqual(['19:15:36.692Z', '19:22:56.341Z', '19:37:32.795Z'])
  expect(manifest.antennaMetresASL).toBe(36) // 12 m station elevation + 24 m feedhorn
  expect(manifest.frames.map((frame) => frame.cloudTime)).toEqual(tops.map((grid) => grid.time))
  for (const [index, scan] of scans.entries()) {
    const grid = tops[index]
    const result = pairedScan(scan, grid, manifest.antennaMetresASL)
    expect(result).toMatchObject({ site: 'KTBW', time: scan.time, endTime: scan.endTime, antennaMetres: 36 })
    expect(result.companion).toMatchObject({
      site: 'GOES-16',
      time: grid.time,
      startTime: grid.startTime,
      endTime: grid.endTime,
      sourceUrl: grid.sourceUrl,
    })
    expect(Date.parse(scan.endTime!)).toBeGreaterThan(Date.parse(grid.endTime))
    expect(columnMaximum(scan).filter(Boolean)).toHaveLength([18190, 18147, 17813][index])
    // The Census Gazetteer internal point for Tampa.
    expect(sampleRadarColumn(result, -82.479673, 27.970086)).toBe([47.5, 37.5, 48][index])
    expect(sampleRadarColumn(result, -82.479673, 27.970086, true)).toBe([-5.5, -3, -4][index])
  }
})

it('rejects a different station, scan time, invalid antenna datum or insufficient satellite coverage', () => {
  const [scan] = scans
  const [grid] = tops
  expect(() => pairedScan(scans[1], grid, 36)).toThrow(/acquisition/)
  expect(() => pairedScan(scan, tops[1], 36)).toThrow(/acquisition/)
  expect(() => pairedScan({ ...scan, site: 'KTLX' }, grid, 36)).toThrow()
  expect(() => pairedScan(scan, { ...grid, site: 'GOES-18' }, 36)).toThrow()
  expect(() => pairedScan(scan, grid, NaN)).toThrow()
  expect(() => pairedScan(scan, { ...grid, bounds: [-84, 18, -75, 34] }, 36)).toThrow(/cover/)
  expect(() => pairedScan(scan, { ...grid, heights: grid.heights.subarray(1) }, 36)).toThrow(/cover/)
})

it('keeps the southwest origin and resolves the GOES top above the antenna to within one metre', () => {
  for (const [index, scan] of scans.entries()) {
    const grid = tops[index]
    const result = pairedScan(scan, grid, 36)
    const heights = result.companion!.heights
    expect(heights).toHaveLength(144 * 136)
    // Independent nearest-cell lookup in the 191 × 179 GOES raster, SW, SE, NW and NE.
    expect([heights[0], heights[143], heights[135 * 144], heights[heights.length - 1]]).toEqual(
      [17287, 17316, 22253, 22282].map((column) => Math.fround(grid.heights[column] / 1000)),
    )
    const mask = pairedSurface(result)!
    let largestError = 0
    let complete = 0
    for (let i = 0; i < heights.length; i++) {
      let weight = 0
      let altitude = 0
      for (let z = 0; z < scan.depth; z++) {
        const alpha = mask[i + z * heights.length]
        weight += alpha
        altitude += alpha * (36 + 200 + z * 400)
      }
      if (weight === 255) complete++
      largestError = Math.max(largestError, Math.abs(altitude / weight - heights[i] * 1000))
    }
    expect(complete).toBe(heights.length)
    expect(largestError).toBeLessThan(1)
  }
})

it('leaves holes for missing tops and heights outside the radar volume', () => {
  const scan = { ...scans[0], width: 2, height: 2, data: new Uint8Array(4 * 45), velocity: undefined }
  const grid = { ...tops[0], width: 2, height: 2, bounds: scan.bounds, heights: Float32Array.of(12300, NaN, 20, 19000) }
  const result = pairedScan(scan, grid, 36)
  expect(result.companion!.heights[1]).toBeNaN()
  expect(pairedSurface(scan)).toBeNull()
  const mask = pairedSurface(result)!
  expect(mask.some(Boolean)).toBe(true)
  expect(mask.every((value, i) => i % 4 === 0 || value === 0)).toBe(true)
})

it('switches the cloud sheet independently of the radar texture and its missing gates', () => {
  const scan = scans[1]
  const original = scan.data.slice()
  const pair = pairedScan(scan, tops[1], 36)
  const off = { ...DEFAULT_STORM_SETTINGS, section: 'ew' as const, cloudTops: false }
  const bare = sectionImage(scan, off).rgba
  const on = sectionImage(pair, { ...off, cloudTops: true }).rgba
  expect(on.some((value, i) => value !== bare[i])).toBe(true)
  expect(sectionImage(pair, off).rgba.every((value, i) => value === bare[i])).toBe(true)
  // The shader toggles only the alpha channel. Reflectivity, validity and lighting stay identical.
  const radar = packVolume(scan, false, 30)
  const packed = packVolume(pair, false, 30)
  const mask = pairedSurface(pair)!
  expect(packed.every((value, i) => value === (i % 4 === 3 ? mask[i >> 2] : radar[i]))).toBe(true)
  expect(pair.velocity).toBe(scan.velocity)
  expect(pair.data.every((value, i) => value === original[i])).toBe(true)
})
