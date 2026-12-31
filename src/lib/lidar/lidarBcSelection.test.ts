import { describe, expect, it } from 'vitest'
import type { FeatureCollection } from 'geojson'
import type { TileOutline } from './lidarBcArea'
import { areaChoices, joinedArea, pickedBytes, pickedCsv, pickedLinks, type PickedTile } from './lidarBcSelection'

const square = (x: number, y: number, size = 0.01) => ({
  type: 'Polygon' as const,
  coordinates: [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
  ],
})

describe('an area from a block file', () => {
  it('names each polygon by its block attribute and leaves out other shapes', () => {
    const file: FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { BLOCK: 'A12' }, geometry: square(-122.8, 53.9) },
        { type: 'Feature', properties: {}, geometry: square(-122.7, 53.9) },
        { type: 'Feature', properties: { name: 'PG-7' }, geometry: square(-122.6, 53.9) },
        {
          type: 'Feature',
          properties: { name: 'road' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
        },
      ],
    }
    const choices = areaChoices(file)
    expect(choices.map((c) => c.label)).toEqual(['A12', 'Polygon 2', 'PG-7'])
    expect(joinedArea(choices).type).toBe('MultiPolygon')
    expect(joinedArea(choices.slice(0, 1))).toBe(choices[0].shape)
  })

  it('refuses a file without polygons, and one still in a projection', () => {
    expect(() => areaChoices({ type: 'FeatureCollection', features: [] })).toThrow('no polygons')
    const albers: FeatureCollection = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: square(1_200_000, 1_000_000, 500) }],
    }
    expect(() => areaChoices(albers)).toThrow('.prj')
  })
})

describe('the picked tiles', () => {
  const tile = (OBJECTID: number, s3Url: string, year: number): TileOutline => ({
    type: 'Feature',
    geometry: square(-122.8, 53.9),
    properties: { OBJECTID, maptile: `093g0${OBJECTID}`, year, oper_name: 'LidarBC Program, "west"', s3Url },
  })
  const picked: PickedTile[] = [
    { id: 'dem2500:1', productId: 'dem2500', tile: tile(1, 'https://nrs.objectstore.gov.bc.ca/a/bc_1.tif', 2024) },
    // An old DSM listed as .tif but stored as .laz: the link points at the stored file.
    { id: 'dsm2500:2', productId: 'dsm2500', tile: tile(2, 'https://nrs.objectstore.gov.bc.ca/a/bc_2_dsm.tif', 2018) },
    {
      id: 'dsm10000:3',
      productId: 'dsm10000',
      tile: tile(3, 'https://nrs.objectstore.gov.bc.ca/a/bc_3_dsm.tif', 2017),
    },
  ]

  it('mixes catalogue bytes only for the stored URL with fallbacks and unknown sizes', () => {
    const sizes = new Map([
      ['https://nrs.objectstore.gov.bc.ca/a/bc_1.tif', 12345],
      ['https://nrs.objectstore.gov.bc.ca/a/bc_2_dsm.tif', 123],
    ])
    expect(pickedBytes(picked, sizes)).toEqual({ bytes: 12345 + 6.8e6, estimated: 1, unmeasured: 1 })
  })

  it('lists one stored link a line', () => {
    expect(pickedLinks(picked).trim().split('\n')).toEqual([
      'https://nrs.objectstore.gov.bc.ca/a/bc_1.tif',
      'https://nrs.objectstore.gov.bc.ca/a/bc_2_dsm.laz',
      'https://nrs.objectstore.gov.bc.ca/a/bc_3_dsm.laz',
    ])
  })

  it('quotes CSV cells that need it', () => {
    const lines = pickedCsv(picked).trim().split('\n')
    expect(lines[0]).toMatch(/^product,grid,format,map_tile/)
    expect(lines[1]).toContain('"LidarBC Program, ""west"""')
    expect(lines[2]).toContain(',LAZ,')
  })

  it('estimates the size from each product’s median, naming what has none', () => {
    expect(pickedBytes(picked)).toEqual({ bytes: 6.5e6 + 6.8e6, estimated: 2, unmeasured: 1 })
  })
})
