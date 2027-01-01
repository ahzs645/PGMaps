import { describe, expect, it } from 'vitest'
import { encode } from 'fast-png'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { analyse } from '../analysis'
import { defaultOptions, type PublicationSource } from '../model'
import { metres, type XY } from '../projection'
import { susceptibility } from './susceptibility'
import type { Relief } from './relief'

function source(id: string, geometry: PublicationSource['geometry'], features: GeoJSON.Feature[]): PublicationSource {
  return {
    id,
    geometry,
    features,
    name: id,
    credit: 'Simulated data',
    attributes: inferAttributes(features),
    style: simpleStyle('#126599'),
  }
}

const bands = source(
  'Areas',
  'fill',
  [1, 2, 3, 4].map((level) => {
    const x = -122.9 + level * 0.035,
      y = 53.9
    return {
      type: 'Feature',
      properties: { level },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [x, y],
            [x + 0.035, y],
            [x + 0.035, y + 0.08],
            [x, y + 0.08],
            [x, y],
          ],
        ],
      },
    }
  }),
)
const options = { ...defaultOptions(bands), design: 'susceptibility' as const, field: 'level', breaks: [2, 3, 4] }
const a = analyse(bands, options)
const image = encode({ width: 1, height: 1, channels: 1, data: Uint8Array.of(187) })
const relief: Relief = {
  name: 'Synthetic shade',
  epsg: 32610,
  bounds: [400000, 5800000, 650000, 6100000],
  url: 'data:image/png;base64,' + btoa(String.fromCharCode(...image)),
  tif: new Uint8Array(),
}

// Calibrate screen positions against the known projected raster, without exposing
// layout internals to the tests or relying on particular UTM projection constants.
const full = susceptibility(a, relief)
const [, xOrigin, yOrigin, width] = full.svg.match(/<image x="([^"]+)" y="([^"]+)" width="([^"]+)"/)!
const mpp = (relief.bounds[2] - relief.bounds[0]) / Number(width)
const crs = metres(a.epsg)
function geographic([x, y]: XY): XY {
  return crs.inverse([
    relief.bounds[0] + (x - Number(xOrigin)) * mpp,
    relief.bounds[3] - (y - Number(yOrigin)) * mpp,
  ] as XY)
}
function point(name: unknown, ...locations: XY[]): GeoJSON.Feature {
  return {
    type: 'Feature',
    properties: { name },
    geometry:
      locations.length === 1
        ? { type: 'Point', coordinates: geographic(locations[0]) }
        : { type: 'MultiPoint', coordinates: locations.map(geographic) },
  }
}
function withPlaces(features: GeoJSON.Feature[], field = 'name') {
  return susceptibility(analyse(bands, { ...options, contextLabelField: field }, source('Places', 'point', features)))
}
function labels(svg: string) {
  return Array.from(
    svg.matchAll(/<text x="([^"]+)" y="([^"]+)" [^>]*fill="#fff" stroke="#222"[^>]*>([^<]*)<\/text>/g),
    (m) => ({ x: +m[1], y: +m[2], text: m[3] }),
  )
}

describe('four-class map annotations', () => {
  it('places numeric zero, escapes text and labels a multipart feature once at an on-frame member', () => {
    const result = withPlaces([
      point(0, [850, 250]),
      point('A & <B>', [-10, 400], [1010, 325], [1050, 630]),
      point(null, [840, 650]),
      point('   ', [1150, 1175]),
    ])
    expect(labels(result.svg).map((v) => v.text)).toEqual(['0', 'A &amp; &lt;B&gt;'])
    expect(result.svg.match(/<circle /g)).toHaveLength(5)
    expect(result.statistics).toMatchObject({ placedLabels: 2, omittedLabels: 0, hiddenMarkers: 0 })
    expect(labels(withPlaces([point('Unrequested', [770, 160])], '').svg)).toHaveLength(0)
  })
  it('preserves the frame, inset, legend, ruler and north arrow and ignores irrelevant off-page names', () => {
    const result = withPlaces([
      ...Array.from({ length: 45 }, (_, i) => point('Off page ' + i, [-20, i + 150])),
      point('Pie', [320, 875]),
      point('Legend', [370, 1115]),
      point('Scale', [220, 1410]),
      point('Compass', [1469, 191]),
      point('Corner', [57, 57]),
      point('Edge', [1547, 1476]),
      point('Both', [175, 1190], [950, 755]),
    ])
    const placed = labels(result.svg)
    expect(placed.map((v) => v.text)).toEqual(['Corner', 'Edge', 'Both'])
    for (const p of placed) {
      expect(p.x).toBeGreaterThan(60)
      expect(p.x + p.text.length * 21).toBeLessThan(1548)
      expect(p.y).toBeGreaterThan(83)
      expect(p.y).toBeLessThan(1472)
    }
    expect(result.statistics).toMatchObject({ placedLabels: 3, hiddenMarkers: 5 })
    expect(result.note).toContain('5 context markers')
  })
  it('reserves later markers, detects overprints and reports unplaceable names without truncating them', () => {
    const result = withPlaces([
      point('First', [1100, 800]),
      point('Blocked', [1100, 800]),
      point(null, [1140, 780]),
      point('W'.repeat(80), [870, 940]),
      point('Independent', [885, 1100]),
    ])
    const placed = labels(result.svg)
    expect(placed.map((d) => d.text)).toEqual(['First', 'Independent'])
    expect(placed[0].x).toBeLessThan(1100)
    expect(result.statistics).toMatchObject({ placedLabels: 2, omittedLabels: 2 })
    expect(result.note).toContain('2 context labels omitted')
    expect(result.svg).not.toContain('W'.repeat(20))
  })
  it('bounds dense point labels and counts omissions only for visible named features', () => {
    const points = Array.from({ length: 56 }, (_, i) => point(i, [760 + (i % 7) * 100, 350 + Math.floor(i / 7) * 115]))
    const result = withPlaces(points)
    expect(result.statistics).toMatchObject({ placedLabels: 40, omittedLabels: 16 })
    expect(labels(result.svg)).toHaveLength(40)
    expect(result.note).toContain('16 context labels omitted')
  })
  it('fits wide glyphs into the legend and leaves unlabelled line context alone', () => {
    const line = source('Boundary', 'line', [
      {
        type: 'Feature',
        properties: { name: 'Line text' },
        geometry: { type: 'LineString', coordinates: [geographic([600, 400]), geographic([1200, 600])] },
      },
    ])
    const thematic = analyse(bands, options, line)
    thematic.result.name = 'W'.repeat(34)
    thematic.result.key[0].label = 'W'.repeat(16)
    const r = susceptibility(thematic)
    expect(r.svg).not.toContain('Line text')
    expect(r.svg).toContain('stroke-dasharray="21 12"')
    expect(+r.svg.match(/<text x="109" y="1100"[^>]*font-size="([.0-9]+)"/)![1]).toBeLessThan(17)
    expect(+r.svg.match(/<text x="189" y="1147"[^>]*font-size="([.0-9]+)"/)![1]).toBeLessThan(30)
  })
  it('warns on partial relief coverage and rejects incompatible grids', () => {
    expect(full.note).not.toContain('only part')
    const partial = susceptibility(a, { ...relief, bounds: a.bounds })
    expect(partial.note).toContain('only part of the map frame')
    expect(partial.statistics).toMatchObject({ partialHillshade: true })
    expect(() => susceptibility(a, { ...relief, bounds: [1, 2, 3, 4] })).toThrow('outside')
    expect(() => susceptibility(a, { ...relief, epsg: 32648 })).toThrow('EPSG:32610')
  })
  it('avoids nonfinite calculations and stalled coordinate ticks at machine precision', () => {
    expect(() => susceptibility({ ...a, bounds: [500000, 6000000, 500000, 6000000] })).toThrow('extent')
    const delta = 1e-13
    const cells = source(
      'Tiny',
      'fill',
      [1, 2, 3, 4].map((level) => {
        const x = 3 + level * delta
        return {
          type: 'Feature',
          properties: { level },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [x, 0],
                [x + delta, 0],
                [x + delta, delta],
                [x, delta],
                [x, 0],
              ],
            ],
          },
        }
      }),
    )
    const tiny = susceptibility(analyse(cells, options))
    expect(tiny.svg).not.toMatch(/NaN|Infinity/)
  })
})
