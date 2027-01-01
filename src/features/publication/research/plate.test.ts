import { describe, expect, it } from 'vitest'
import { encode } from 'fast-png'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { analyse } from '../analysis'
import { defaultOptions, type PublicationSource } from '../model'
import { metres, type Bounds, type XY } from '../projection'
import type { Relief } from './relief'
import { plate } from './plate'

function layer(
  geometry: PublicationSource['geometry'],
  items: GeoJSON.Geometry[],
  name = 'Survey sites',
): PublicationSource {
  const features: GeoJSON.Feature[] = items.map((g, i) => ({
    type: 'Feature',
    geometry: g,
    properties: { name: `Site ${i + 1}`, reading: i + 1 },
  }))
  return {
    id: name,
    name,
    credit: 'Synthetic data',
    geometry,
    features,
    attributes: inferAttributes(features),
    style: simpleStyle('#1671ab'),
  }
}
const coords: XY[] = [
  [-122.82, 53.97],
  [-122.7, 53.97],
  [-122.82, 53.88],
  [-122.7, 53.88],
]
const sites = layer(
  'point',
  coords.map((coordinates) => ({ type: 'Point', coordinates })),
)
const opts = { ...defaultOptions(sites), design: 'plate' as const, labelField: 'name' }
const analysis = analyse(sites, opts)
const data = (type: string, bytes: Uint8Array) => `data:image/${type};base64,${btoa(String.fromCharCode(...bytes))}`
const png = encode({ width: 4, height: 3, channels: 1, data: Uint8Array.from({ length: 12 }, (_, i) => i * 20) })
const photo = data('png', png)
// An 8×8 neutral grayscale JPEG with one all-zero DCT block.
const jpg =
  'data:image/jpeg;base64,/9j/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAAIAAgBAREA/8QAJgABAAAAAAAAAAAAAAAAAAAAABABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAPwA//9k='
function records(result: ReturnType<typeof plate>) {
  return result.statistics!.panels as {
    panel: string
    kind: string
    extent?: Bounds
    scaleBarMetres?: number
    caption: string
  }[]
}

describe('research plate', () => {
  it('renders a deterministic map-only plate with four zooms of actual locations and true distance bars', () => {
    const original = structuredClone(analysis)
    const result = plate(analysis)
    expect(result.svg).toBe(plate(analysis).svg)
    expect(analysis).toEqual(original)
    expect(result.width).toBe(170)
    expect(result.height).toBeCloseTo(87.26, 2)
    expect(result.svg).toContain('Dai et al. (2023), Fig. 5')
    expect(result.svg).toContain('10.3390/rs15030596')
    expect(result.svg).toContain('Synthetic data')
    expect(result.svg).toMatch(/°(?:\d+′)?W/)
    expect(result.svg).toMatch(/°(?:\d+′)?N/)
    expect(result.svg).toContain('Site 1')
    expect(result.svg).not.toMatch(/NaN|Infinity|<image|undefined/)
    expect(result.svg.match(/>N<\/text>/g)).toHaveLength(5)
    const [w, s, e, n] = result.statistics!.extent as Bounds
    const crs = metres(analysis.epsg)
    const panels = records(result)
    expect(panels.map((r) => r.panel)).toEqual(['b1', 'b2', 'b3', 'b4'])
    for (const [i, r] of panels.entries()) {
      const [x, y] = crs.forward(coords[i])
      const [left, bottom, right, top] = r.extent!
      expect(w <= left && left <= x && x <= right && right <= e).toBe(true)
      expect(s <= bottom && bottom <= y && y <= top && top <= n).toBe(true)
      expect((right - left) / 360).toBeCloseTo((e - w) / 855 / 2, 6)
      expect(r.scaleBarMetres).toBeGreaterThan(0)
      expect(r.scaleBarMetres).toBeLessThan(right - left)
    }
  })
  it('uses progressively tighter extents for repeated locations without inventing sites', () => {
    const single = analyse({ ...sites, features: [sites.features[0]] }, opts)
    const result = plate(single)
    const widths = records(result).map(({ extent }) => extent![2] - extent![0])
    widths.slice(1).forEach((v, i) => expect(v).toBeCloseTo(widths[i] / 2))
    expect(result.svg).toContain('1·2·3·4')
    expect(result.svg).not.toContain('Site 2')
  })
  it('mixes supplied images and generated details without adding a false scale or image coordinates', () => {
    const result = plate(analysis, {
      images: [photo, null, jpg, null, jpg, photo],
      captions: ['North & west', null, 'Profile', null, 'Field <A>', 'Field B'],
      credit: 'Original <images>',
    })
    expect(result.height).toBeCloseTo(144.81, 2)
    expect(result.svg).toContain('North &amp; west')
    expect(result.svg).toContain('Field &lt;A&gt;')
    expect(result.svg).toContain('Original &lt;images&gt;')
    expect(result.svg.match(/>N<\/text>/g)).toHaveLength(3)
    expect(result.svg.match(/<image /g)).toHaveLength(4)
    expect(result.svg).toContain(`xlink:href="${jpg}"`)
    expect(result.svg).toContain('preserveAspectRatio="xMidYMid meet"')
    expect(records(result).map((r) => r.kind)).toEqual(['image', 'map', 'image', 'map', 'photo', 'photo'])
    for (const r of records(result).filter((r) => r.kind !== 'map')) {
      expect(r.extent).toBeUndefined()
      expect(r.scaleBarMetres).toBeUndefined()
    }
    expect(JSON.stringify(result.statistics)).not.toContain('base64')
    const one = plate(analysis, { images: [null, null, null, null, null, jpg], credit: 'Source' })
    expect(records(one).map((r) => r.panel)).toEqual(['b1', 'b2', 'b3', 'b4', 'c'])
  })
  it('rejects active content, arbitrary links, malformed or oversized images, extra slots and missing credits', () => {
    const large = png.slice()
    new DataView(large.buffer).setUint32(16, 12_000_000)
    const cases = [
      'https://example.org/photo.jpg',
      'data:image/svg+xml;base64,PHN2Zy8+',
      'data:image/png;base64,PHN2Zy8+',
      photo + '" onload="alert(1)',
      photo.slice(0, -8),
      photo.replace('/png', '/jpeg'),
      jpg.replace('/jpeg', '/png'),
      jpg.slice(0, -8),
      data('png', large),
    ]
    for (const url of cases) expect(() => plate(analysis, { images: [url], credit: 'Source' })).toThrow()
    expect(() => plate(analysis, { images: [photo] })).toThrow('credit')
    expect(() => plate(analysis, { images: Array(7).fill(null) })).toThrow('slots')
    expect(() => plate(analysis, { captions: ['x'.repeat(101)] })).toThrow('caption')
    const svg = plate(analysis, { images: [photo], captions: ['<script> & "A"'], credit: '<svg> & "B"' }).svg
    expect(svg).toContain('&lt;script&gt;')
    expect(svg).not.toContain('<script>')
  })
  it('projects polygons with holes and named point context over local hillshade', () => {
    const county = layer(
      'fill',
      [
        {
          type: 'Polygon',
          coordinates: [
            [
              [-122.85, 53.85],
              [-122.65, 53.85],
              [-122.65, 54],
              [-122.85, 54],
              [-122.85, 53.85],
            ],
            [
              [-122.8, 53.9],
              [-122.8, 53.95],
              [-122.75, 53.95],
              [-122.75, 53.9],
              [-122.8, 53.9],
            ],
          ],
        },
      ],
      'Districts',
    )
    const a = analyse(county, { ...defaultOptions(county), design: 'plate', contextLabelField: 'name' }, sites)
    const relief: Relief = {
      epsg: 32610,
      name: 'Test & relief',
      bounds: [480000, 5930000, 580000, 6050000],
      url: photo,
      tif: new Uint8Array(),
    }
    const result = plate(a, {}, relief)
    expect(result.svg).toContain('Test &amp; relief')
    expect(result.svg).toContain('Site 1')
    expect(result.svg).toContain('fill-rule="evenodd"')
    expect(result.svg.match(/<image /g)).toHaveLength(5)
    expect(() => plate(a, {}, { ...relief, epsg: 32611 })).toThrow('EPSG:32610')
    expect(() => plate(a, {}, { ...relief, bounds: [0, 0, 100, 100] })).toThrow('outside')
  })
  it('clips lines at each detail frame and never accepts CSS URL fills', () => {
    const lines = layer('line', [{ type: 'LineString', coordinates: coords }])
    const result = plate(analyse(lines, { ...defaultOptions(lines), design: 'plate', labelField: 'name' }))
    expect(result.svg).toContain('Site 1')
    expect(result.svg).not.toMatch(/NaN|Infinity/)
    const bad = structuredClone(analysis)
    bad.result.key[0].color = 'url(https://example.com/inject.svg)'
    expect(() => plate(bad)).toThrow('colour')
  })
})
