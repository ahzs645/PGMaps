import { describe, expect, it } from 'vitest'
import { parseColourTable } from './colourTable'
import { tileTemplate } from './geomet'
import {
  BIN_COUNT,
  RAIN_ZR,
  SNOW_ZR,
  binColours,
  binDbz,
  binStyleSld,
  colourBins,
  dbzFromRate,
  decodeBins,
  rateFromDbz,
} from './radarEncoding'

describe('Z–R relations', () => {
  it('turn reflectivity into a rate and back', () => {
    // Marshall–Palmer: 23 dBZ is about 1 mm/h of rain.
    expect(rateFromDbz(23, RAIN_ZR)).toBeCloseTo(1, 2)
    for (const zr of [RAIN_ZR, SNOW_ZR]) expect(dbzFromRate(rateFromDbz(37.5, zr), zr)).toBeCloseTo(37.5, 9)
  })
})

describe('binStyleSld', () => {
  const sld = binStyleSld('RADAR_1KM_RRAI', RAIN_ZR)

  it('writes one rising entry a bin, its number in red, and closes the top bin', () => {
    const entries = [...sld.matchAll(/color="#([0-9a-f]{6})" quantity="([^"]+)"/g)]
    expect(entries).toHaveLength(BIN_COUNT + 1)
    expect(entries[0][1]).toBe('010000')
    expect(entries.at(-1)![1]).toBe(`${BIN_COUNT.toString(16)}0000`)
    const rates = entries.map((entry) => Number(entry[2]))
    for (let i = 1; i < rates.length; i += 1) expect(rates[i]).toBeGreaterThan(rates[i - 1])
  })

  it('keeps the tile URL under GeoMet’s limit (8,239 characters were refused, 6,178 served)', () => {
    expect(tileTemplate('RADAR_1KM_RRAI', { sld, time: '2026-12-14T18:00:00Z' }).length).toBeLessThan(6600)
  })
})

describe('decodeBins and colourBins', () => {
  it('reads only opaque red-only pixels in range as bins', () => {
    const pixels = [
      [3, 0, 0, 255],
      [3, 0, 0, 128], // not opaque
      [3, 1, 0, 255], // not a bin colour
      [BIN_COUNT + 1, 0, 0, 255], // out of range
      [0, 0, 0, 0],
    ].flat()
    expect([...decodeBins(pixels)]).toEqual([3, 0, 0, 0, 0])
  })

  it('colours each bin by its middle under the table and leaves the rest clear', () => {
    const table = parseColourTable('SolidColor: 20 0 255 0\nSolidColor: 40 255 0 0')
    const lut = binColours(table)
    const below = 15 - 5 + 1 // the bin 15–16 dBZ
    const green = 25 - 5 + 1
    const red = 45 - 5 + 1
    expect(binDbz(green)).toBe(25.5)
    expect([...colourBins(Uint8Array.from([0, below, green, red]), lut)]).toEqual([
      0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 0, 255, 255, 0, 0, 255,
    ])
  })
})
