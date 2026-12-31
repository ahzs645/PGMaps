import { describe, expect, it } from 'vitest'
import { catalogue, cropGrid, project, scanUrl, type NativeClouds } from './satelliteGrid'

const time = Date.UTC(2026, 11, 29, 19, 20)
const spec: NativeClouds = {
  startTime: '2026-12-29T19:20:21.1Z',
  endTime: '2026-12-29T19:29:51.9Z',
  width: 1086,
  height: 1086,
  data: new Uint16Array(),
  flags: new Uint8Array(),
  fill: 65535,
  validRange: [0, 65530],
  scale: 0.30520370602607727,
  offset: 0,
  xStart: -0.15189999341964722,
  xStep: 0.0002800000074785203,
  yStart: 0.15189999341964722,
  yStep: -0.0002800000074785203,
  origin: -75,
  semiMajor: 6378137,
  semiMinor: 6356752.31414,
  perspectiveHeight: 35786023,
}

describe('NOAA GOES full-disk cloud heights', () => {
  it('requests the exact 10-minute acquisition slot, never a different platform or creation time', () => {
    const key = 'ABI-L2-ACHAF/2026/363/19/OR_ABI-L2-ACHAF-M6_G19_s20263631920211_e20263631929519_c20263631932202.nc'
    const xml = '<Contents><Key>' + key + '</Key></Contents>'
    expect(scanUrl('goes-east', time, xml)).toBe('https://noaa-goes19.s3.amazonaws.com/' + key)
    expect(scanUrl('goes-east', time + 600000, xml)).toBeNull()
    expect(scanUrl('goes', time, xml)).toBeNull()
    expect(scanUrl('goes-east', time, xml.replace('OR_ABI', '../OR_ABI'))).toBeNull()
    expect(catalogue('goes-east', Date.UTC(2024, 9, 9, 19, 10))).toMatchObject({
      site: 'GOES-16',
      prefix: 'ABI-L2-ACHAF/2024/283/19/',
    })
    expect(catalogue('goes', Date.UTC(2026, 0, 1))).toMatchObject({
      site: 'GOES-18',
      prefix: 'ABI-L2-ACHAF/2026/001/00/',
    })
  })

  it('matches PROJ geos sweep=x native pixels for two observed scan projections and masks the hidden hemisphere', () => {
    // Independently evaluated with pyproj on the GOES-18 / -19 ACHA
    // projection attributes for the 2026-12-29 19:10 / 19:20 UTC scans.
    expect(project(spec, -98, 35)).toBe(196 * 1086 + 348)
    expect(project(spec, -84, 25)).toBe(280 * 1086 + 454)
    expect(project(spec, 105, 0)).toBe(-1)
    const west = { ...spec, origin: -137 }
    expect(project(west, -123.2, 49.1)).toBe(95 * 1086 + 635)
    expect(project(west, 179, 12)).toBe(418 * 1086 + 134)
    expect(project(west, -181, 12)).toBe(project(west, 179, 12))
  })

  it('uses south-first rows and preserves official quality, fill, time, and height units', () => {
    const data = Uint16Array.from({ length: 49 }, (_, i) => 1000 * Math.floor(i / 7) + 10 * (i % 7))
    const native = {
      ...spec,
      origin: 0,
      width: 7,
      height: 7,
      xStart: -0.00084,
      yStart: 0.00084,
      flags: new Uint8Array(49),
      data,
      scale: 0.5,
      offset: 1,
    }
    const request = {
      time,
      source: 'goes-east' as const,
      site: 'GOES-19',
      sourceUrl: 'https://example.org/data.nc',
      bounds: [-0.09, -0.09, 0.09, 0.09] as [number, number, number, number],
    }
    data[3 * 7 + 3] = 65535
    native.flags[4 * 7 + 2] = 1
    const grid = cropGrid(request, native)
    expect(grid.width).toBe(3)
    expect(grid.height).toBe(3)
    expect(Array.from(grid.heights)).toEqual([NaN, 2016, 2021, 1511, NaN, 1521, 1011, 1016, 1021])
    const target = { width: 2, height: 2 }
    // At ±0.045° all four centres fall on the native fill pixel. At
    // ±0.060° they select the distinct native neighbours instead.
    expect(() => cropGrid({ ...request, target }, native)).toThrow(/No good-quality/)
    const direct = cropGrid({ ...request, target, bounds: [-0.12, -0.12, 0.12, 0.12] }, native)
    expect(Array.from(direct.heights)).toEqual([NaN, 2021, 1011, 1021])
    expect(() => cropGrid({ ...request, target: { width: 257, height: 2 } }, native)).toThrow(/target size/)
    expect(() => cropGrid({ ...request, bounds: [100, 0, 101, 1], target: { width: 2, height: 2 } }, native)).toThrow(
      /footprint/,
    )
    expect(() => cropGrid({ ...request, time: time - 600000 }, native)).toThrow(/times differ/)
    native.flags.fill(3)
    expect(() => cropGrid(request, native)).toThrow(/No good-quality/)
  })
})
