import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec'
import { describe, expect, it } from 'vitest'
import { indexOf, stops, type StopId } from '../core/trip'
import { routeStyle } from '../routeStyle'
import { osmCredit } from './roads'
import { east, north, south, west } from './terrainElevation'

const bytes = readFileSync(new URL('./roads.geojson', import.meta.url))
const data: GeoJSON.FeatureCollection<GeoJSON.MultiLineString, { kind: string }> = JSON.parse(bytes.toString())

describe('Geographic context in the frame and trip maps', () => {
  it('keeps one attributed underlay beneath the story, with no glyph or tile service', () => {
    const { dark: style } = routeStyle(null)
    expect(validateStyleMin(style)).toEqual([])
    expect(style.sources['nevada-roads']).toMatchObject({
      type: 'geojson',
      data: expect.stringContaining('roads.geojson'),
      attribution: osmCredit,
    })
    const lines = style.layers.filter((layer) => 'source' in layer && layer.source === 'nevada-roads')
    expect(lines.map((line) => line.id)).toEqual(['roads-track', 'roads-street', 'roads-highway'])
    expect(lines.every((line) => line.type === 'line')).toBe(true)
    expect(style.layers.indexOf(lines[2])).toBeLessThan(style.layers.findIndex((layer) => layer.id === 'shadow'))
    expect(style.glyphs).toBeUndefined()
  })

  it('packs only classified linework within the terrain grid and keeps ODbL attribution with the data', () => {
    expect(gzipSync(bytes).length).toBeLessThan(1_000_000)
    expect(data).toMatchObject({
      attribution: '© OpenStreetMap contributors',
      license: 'https://opendatacommons.org/licenses/odbl/1-0/',
    })
    expect(data.features.map((f) => f.properties.kind).sort()).toEqual(['highway', 'street', 'track'])
    for (const f of data.features) {
      expect(Object.keys(f.properties)).toEqual(['kind'])
      expect(f.geometry.type).toBe('MultiLineString')
      expect(
        f.geometry.coordinates.every(
          (line) => line.length > 1 && line.every(([x, y]) => x > west && x < east && y > south && y < north),
        ),
      ).toBe(true)
    }
  })

  it('covers the hotel, fuel stop, mine, pass and camps with local geometry', () => {
    const near = (id: StopId, kind: string) => {
      const [lng, lat] = stops[indexOf(id)].point
      return data.features
        .find((f) => f.properties.kind === kind)
        ?.geometry.coordinates.some((line) =>
          line.some(([x, y]) => Math.abs(x - lng) < 0.012 && Math.abs(y - lat) < 0.01),
        )
    }
    for (const id of ['clown', 'beatty', 'vegas'] as const) {
      expect(near(id, 'highway')).toBe(true)
      expect(near(id, 'street')).toBe(true)
    }
    for (const id of ['ludwig', 'winch', 'playa', 'frozen'] as const) expect(near(id, 'track')).toBe(true)
  })
})
