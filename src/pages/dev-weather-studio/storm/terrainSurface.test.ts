import { describe, expect, it } from 'vitest'
import type { RadarVolume } from '../radar-volume/types'
import { DEFAULT_CAMERA, projection } from './projection'
import { clearTerrain, groundHit, heightAt, terrainHierarchy, terrainSurface } from './terrainSurface'
import { DEFAULT_STORM_SETTINGS, type StormCamera } from './types'
import { pickEcho, radarCode } from './volume'

const slab = { bottomKm: 0, topKm: 2 }
const relief = (width: number, ...metres: number[]) => ({
  width,
  height: metres.length / width,
  metres: Float32Array.from(metres),
})

describe('weather volume terrain coordinates', () => {
  it('uses the radar antenna and volume base as separate offsets and invalidates a changed vertical scale', () => {
    const dem = relief(2, 263, 388, 513, 638)
    const surface = terrainSurface(dem, slab, 388)!
    expect([...surface.z]).toEqual([-0.0625, 0, 0.0625, 0.125])
    expect(surface).toMatchObject({ low: -0.0625, high: 0.125, metres: 2000 })
    expect(terrainSurface(dem, { ...slab }, 388)).toBe(surface)
    expect(terrainSurface(dem, { bottomKm: -0.125, topKm: 1.875 }, 388)!.low).toBe(0)
    expect(terrainSurface(dem, slab, 263)!.high).toBe(0.1875)
    expect(terrainSurface(dem, { ...slab, topKm: 4 }, 263)!.high).toBe(0.09375)
    expect([...dem.metres]).toEqual([263, 388, 513, 638])
  })

  it('samples north-first DEM centres in south-origin coordinates and clamps the half-cell margins', () => {
    const surface = terrainSurface(relief(2, 0, 500, 1000, 2000), slab, 0)!
    expect(heightAt(surface, 0.25, 0.75)).toBe(0)
    expect(heightAt(surface, 0.75, 0.75)).toBe(0.25)
    expect(heightAt(surface, 0, 0)).toBe(0.5)
    expect(heightAt(surface, 1, 0)).toBe(1)
    expect(heightAt(surface, 0.5, 1)).toBe(0.125)
    expect(heightAt(surface, 0.5, 0.5)).toBe(0.4375)
    // The four weights for NW, NE, SW, SE are 9/16, 3/16, 3/16, 1/16.
    expect(heightAt(surface, 0.375, 0.625)).toBe(0.203125)
  })

  it('bounds the clamped edge patches and every tile sharing a peak, including partial last tiles', () => {
    const metres = new Float32Array(72 * 10).fill(-250)
    metres[7 * 72 + 7] = 1250
    metres[9 * 72 + 71] = 1750
    const surface = terrainSurface({ width: 72, height: 10, metres }, slab, 0)!
    const hierarchy = terrainHierarchy(surface)
    expect(terrainHierarchy(surface)).toBe(hierarchy)
    expect(hierarchy.map(({ width, height, span }) => [width, height, span])).toEqual([
      [73, 11, 1],
      [10, 2, 8],
      [2, 1, 64],
    ])
    const [patches, tiles, blocks] = hierarchy
    expect(patches.maxima[0]).toBe(-0.125)
    expect(patches.maxima[10 * 73 + 72]).toBe(0.875)
    // The peak touches four 8-patch tiles at their shared corner.
    for (const i of [0, 1, 10, 11]) expect(tiles.maxima[i]).toBe(0.625)
    expect(tiles.maxima[2]).toBe(-0.125)
    expect(tiles.maxima[19]).toBe(0.875)
    expect([...blocks.maxima]).toEqual([0.625, 0.875])
  })

  it('rejects incomplete, non-finite and malformed terrain rather than hiding weather behind a false surface', () => {
    const dem = relief(2, 100, 200)
    expect(terrainSurface(undefined, slab, 0)).toBeUndefined()
    expect(terrainSurface({ ...dem, height: 2 }, slab, 0)).toBeUndefined()
    expect(terrainSurface({ width: 0, height: 1, metres: new Float32Array() }, slab, 0)).toBeUndefined()
    expect(terrainSurface(relief(2, 20, NaN), slab, 0)).toBeUndefined()
    expect(terrainSurface(relief(2, Infinity, 0), slab, 0)).toBeUndefined()
    expect(terrainSurface(relief(1.5, 0, 10, 20), slab, 0)).toBeUndefined()
    expect(terrainSurface(dem, slab, NaN)).toBeUndefined()
    for (const topKm of [0, -1, NaN, Infinity]) {
      expect(terrainSurface(dem, { bottomKm: 0, topKm }, 0)).toBeUndefined()
    }
  })

  it('lifts only a low flight eye to 120 m above the local sample without mutating the camera', () => {
    const surface = terrainSurface(relief(2, 1000, 0, 0, 2000), slab, 0)!
    const eye: StormCamera = { ...DEFAULT_CAMERA, flight: [0.25, 0.75, 0.1], flightMix: 0.8 }
    expect(clearTerrain(DEFAULT_CAMERA, surface)).toBe(DEFAULT_CAMERA)
    expect(clearTerrain(eye, undefined)).toBe(eye)
    const safe = clearTerrain(eye, surface)
    expect(safe).toEqual({ ...eye, flight: [0.25, 0.75, 0.56] })
    expect(eye.flight![2]).toBe(0.1)
    expect(clearTerrain(safe, surface)).toBe(safe)
    expect(clearTerrain({ ...eye, flight: [0.75, 0.25, 0.1] }, surface).flight![2]).toBe(0.99)
  })
})

describe('first terrain intercept', () => {
  const flat = terrainSurface(relief(1, 1000), slab, 0)!

  it('returns ray distance in the supplied parameterization, including parallel rays on the footprint edges', () => {
    for (const [x, y] of [
      [0.5, 0.5],
      [0, 0],
      [1, 0.5],
      [0.5, 1],
    ]) {
      expect(groundHit(flat, x, y, 1, 0, 0, -2)).toBeCloseTo(0.25, 5)
    }
    expect(groundHit(flat, 0.5, 0.5, 0.5, 0, 0, -1)).toBe(0)
  })

  it('keeps ground below the first MRMS layer even at negative sea-level elevations', () => {
    const mrms = { bottomKm: 0.375, topKm: 12.125 }
    for (const elevation of [0, -25]) {
      const surface = terrainSurface(relief(1, elevation), mrms, 0)!
      const belowBase = (375 - elevation) / 11750
      expect(surface.low).toBeCloseTo(-belowBase, 7)
      expect(groundHit(surface, 0.5, 0.5, 0.8, 0, 0, -1)).toBeCloseTo(0.8 + belowBase, 5)
    }
  })

  it('clips rays entering and leaving either side and ignores intersections behind the eye', () => {
    expect(groundHit(flat, -0.25, 0.5, 1, 1, 0, -1)).toBeCloseTo(0.5, 5)
    expect(groundHit(flat, 1.25, 0.5, 1, -1, 0, -1)).toBeCloseTo(0.5, 5)
    expect(groundHit(flat, 0.9, 0.5, 1, 1, 0, -1)).toBe(Infinity)
    expect(groundHit(flat, 0.5, -0.1, 1, 0, 0, -1)).toBe(Infinity)
    expect(groundHit(flat, 0.5, 0.5, 1, 0, 0, 1)).toBe(Infinity)
    expect(groundHit(flat, 0.5, 0.5, 1, 0, 1, 0)).toBe(Infinity)
    expect(groundHit(flat, 0.5, 0.5, 0.5, 0, 0, 0)).toBe(Infinity)
    expect(groundHit(flat, 0.5, 0.5, 1, Infinity, 0, -1)).toBe(Infinity)
  })

  it('hits the first mountain from a horizontal eye below its peak', () => {
    const ridge = terrainSurface(relief(5, 0, 1000, 0, 2000, 0), slab, 0)!
    // The western slope climbs from 0 to 1000 m between x=.1 and x=.3.
    // At 750 m, the first crossing is x=.25, not the taller ridge at x=.575.
    expect(groundHit(ridge, 0.01, 0.5, 0.375, 1, 0, 0)).toBeCloseTo(0.24, 10)
    const solitary = terrainSurface(relief(1, 0, 1000, 0), slab, 0)!
    expect(groundHit(solitary, 0.5, 0.01, 0.375, 0, 1, 0)).toBeCloseTo(5 / 12 - 0.01, 10)
  })

  it('retains narrow peaks across a full 512-sample DEM in all four directions', () => {
    const metres = new Float32Array(512)
    metres[63] = metres[415] = 1000
    const row = terrainSurface({ width: 512, height: 1, metres }, slab, 0)!
    const column = terrainSurface({ width: 1, height: 512, metres }, slab, 0)!
    // An eye at 998 m cuts just 0.004 of one sample interval across each peak.
    const first = 63.498 / 512 - 0.01
    const last = 0.99 - 415.502 / 512
    expect(groundHit(row, 0.01, 0.5, 0.499, 1, 0, 0)).toBeCloseTo(first, 10)
    expect(groundHit(row, 0.99, 0.5, 0.499, -1, 0, 0)).toBeCloseTo(last, 10)
    expect(groundHit(column, 0.5, 0.99, 0.499, 0, -1, 0)).toBeCloseTo(first, 10)
    expect(groundHit(column, 0.5, 0.01, 0.499, 0, 1, 0)).toBeCloseTo(last, 10)
  })

  it('finds the nearer root and exact grazing contact inside a bilinear saddle', () => {
    const saddle = terrainSurface(relief(2, 0, 2000, 2000, 0), slab, 0)!
    // The NW–SE diagonal has height 2t(1−t) between the two low sample centres.
    for (const sign of [1, -1]) {
      const x = sign > 0 ? 0.25 : 0.75
      const hit = (z: number, dz = 0) => groundHit(saddle, x, 1 - x, z, 0.5 * sign, -0.5 * sign, dz)
      expect(hit(0.5 - 2e-8)).toBeCloseTo(0.4999, 10)
      expect(hit(0.5)).toBeCloseTo(0.5, 10)
      expect(hit(0.5 + 2e-8)).toBe(Infinity)
      expect(hit(0.5, -0.125)).toBeCloseTo((2.125 - Math.sqrt(2.125 ** 2 - 4)) / 4, 10)
    }
  })

  it('occludes the stronger echo behind a mountain even when a weather section cuts away the foreground', () => {
    const terrain = terrainSurface(relief(5, 0, 1000, 0, 2000, 0), slab, 0)!
    const volume: RadarVolume = {
      ...slab,
      width: 5,
      height: 1,
      depth: 1,
      bounds: [0, 0, 1, 1],
      site: 'Test',
      time: '2026-01-01T00:00:00Z',
      data: Uint8Array.of(radarCode(30), 0, 0, radarCode(60), 0),
    }
    const p = projection([1, 1, 2], { ...DEFAULT_CAMERA, yaw: 90, pitch: 0, flight: [0.01, 0.5, 0.375] }, 320, 240)
    const cut = { ...DEFAULT_STORM_SETTINGS, section: 'ns' as const, cut: 50 }
    expect(pickEcho(volume, cut, p, p.cx, p.cy)).toBe(3)
    expect(pickEcho(volume, DEFAULT_STORM_SETTINGS, p, p.cx, p.cy, terrain)).toBe(0)
    expect(pickEcho(volume, cut, p, p.cx, p.cy, terrain)).toBeNull()
  })
})
