import { describe, expect, it } from 'vitest'
import { NAZKO, type Cloud } from '../../cloud'
import type { PlotTile } from '../../tileMetrics'
import {
  revelstokeSite,
  centre,
  coordinateText,
  geographicSite,
  hasTerrain,
  lonLat,
  publicPlot,
  sampledSurface,
  siteOf,
} from './site'

const scan: Cloud = {
  id: '3792',
  label: 'Pre-thinning',
  size: 80,
  crs: 26911,
  origin: [402050.25, 5693543.25],
  positions: new Float32Array([0, 0, -0.125, 1, 2, 8, 1.1, 2.1, 9, 74, 78.25, 12]),
  ids: new Uint32Array([0, 1, 2, 3]),
  sourceCount: 24348492,
  source: 'fixture',
  heightRange: [-0.125, 12],
  models: [],
}
describe('Survey location', () => {
  it.each([
    ['3792', 402049.552375, 5693542.12155],
    ['3793', 402049.552449, 5693542.121585],
  ] as const)(
    'uses the independent structural grid of flight %s while retaining its point extent',
    (id, west, south) => {
      const tiles = Array.from({ length: 16 }, (_, i) => {
        const tile = {
          tile_id: i + 1,
          tile_xmin: west + (i % 4) * 20,
          tile_ymin: south + Math.floor(i / 4) * 20,
        } as PlotTile
        return { fm: tile, sat: tile }
      })
      const site = siteOf({ ...scan, id, origin: [402050, 5693542], tiles })
      expect(site.bounds).toEqual([west, south, west + 80, south + 80])
      expect(site.pointBounds).toEqual(revelstokeSite(id).bounds)
      expect(site.pointBounds![0]).toBeGreaterThan(west)
      expect(site.pointBounds![1]).toBeGreaterThan(south)
      expect(site.tiles![15]).toEqual({ id: 16, bounds: [west + 60, south + 60, west + 80, south + 80] })
      expect(geographicSite(site)!.collection.features).toHaveLength(16)
    },
  )
  it('converts the public UTM centre to longitude and latitude without asserting polygon accuracy', () => {
    const site = revelstokeSite('3792')
    const ll = lonLat(centre(site.bounds), site.crs)!
    expect(ll[0]).toBeCloseTo(-118.40705, 4)
    expect(ll[1]).toBeCloseTo(51.38503, 4)
    expect(coordinateText([-118.40705, 51.38503])).toBe('51.38503° N, 118.40705° W')
    expect(geographicSite(site)!.collection.features).toHaveLength(1)
  })
  it('uses rectangular sample bounds independently for each acquisition and local files', () => {
    const site = siteOf(scan)
    expect(site.bounds).toEqual([402050.068225, 5693542.6374, 402129.036525, 5693621.6057])
    const other = siteOf({ ...scan, id: '3793', origin: [402055, 5693540] })
    expect(other.bounds).not.toEqual(site.bounds)
    expect(siteOf({ ...scan, id: 'local' }).bounds).toEqual([402050.25, 5693543.25, 402124.25, 5693621.5])
    const ring = geographicSite(site)!.collection.features[0].geometry.coordinates[0]
    expect(ring[0]).toEqual(ring[4])
    expect(ring[1][0]).toBeGreaterThan(ring[0][0])
    expect(ring[2][1]).toBeGreaterThan(ring[1][1])
    expect(lonLat([123, 456], 0)).toBeNull()
  })
  it('keeps the actual inventory footprint and full analysis grid for a cropped detail tile', () => {
    expect(siteOf({ ...scan, id: '0-28', size: 50 }).bounds.slice(2)).toEqual([402100.25, 5693593.25])
    const site = siteOf({ ...scan, id: NAZKO, origin: [1163610, 886089], crs: 3005, size: 100, detailTile: 4 })
    expect(site.detail).toBe(4)
    expect(site.bounds).toEqual([1163610, 886089, 1163710, 886189])
  })
  it('uses occupied-cell maxima for the thumbnail and keeps negative heights', () => {
    const surface = sampledSurface(scan)!
    expect(surface.scale.domain).toEqual([-0.125, 12])
    expect([...surface.paths.values()].join('').match(/M/g)).toHaveLength(3)
    expect(surface.paths.has(surface.scale.colorForValue(9))).toBe(true)
    expect(sampledSurface({ ...scan, positions: new Float32Array() })).toBeNull()
  })
  it('estimates terrain only for inventory cores with source elevations and leaves unobserved cells blank', () => {
    const core: Cloud = {
      ...scan,
      id: '1-19',
      crs: 3157,
      size: 50,
      positions: new Float32Array([0.2, 0.8, 1, 0.9, 0.1, 7, 3.7, 2.1, 12, 4.2, 4.5, 13]),
      elevation: new Float64Array([601, 611, 615, 619]),
    }
    const terrain = sampledSurface(core, true)!
    expect(terrain.label).toBe('Ground elevation')
    expect(terrain.step).toBe(1)
    expect(terrain.scale.domain).toEqual([602, 606])
    expect([...terrain.paths.values()].join('').match(/M/g)).toHaveLength(3)
    expect(sampledSurface(scan, true)).toBeNull()
    expect(hasTerrain({ ...scan, elevation: core.elevation })).toBe(false)
    expect(hasTerrain({ ...core, elevation: undefined })).toBe(false)
    expect(hasTerrain({ ...core, id: 'local' })).toBe(false)
    expect(publicPlot({ ...core, id: '99-99' })).toBe(false)
    expect(publicPlot({ ...core, id: NAZKO, crs: 3005 })).toBe(true)
  })
})
