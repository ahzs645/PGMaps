import { describe, expect, it } from 'vitest'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { analyse } from '../analysis'
import { readOptions, type PublicationSource } from '../model'
import { cells, clusters, density } from './atlas'

function source(geometry: PublicationSource['geometry'], features: GeoJSON.Feature[]): PublicationSource {
  return {
    id: geometry,
    geometry,
    features,
    name: geometry,
    credit: 'Synthetic example',
    style: simpleStyle('#387531'),
    attributes: inferAttributes(features),
  }
}
function points(n = 9) {
  return source(
    'point',
    Array.from(
      { length: n },
      (_, i): GeoJSON.Feature => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-122.8 + (i % 250) * 0.001, 53.92 + Math.floor(i / 250) * 0.001] },
        properties: { reading: i === 4 ? null : i % 17 },
      }),
    ),
  )
}
function grid(delta = 0.01) {
  return source(
    'fill',
    Array.from({ length: 5 }, (_, i): GeoJSON.Feature => {
      const x = -122.8 + delta * i,
        y = 53.92
      return {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [x, y],
              [x + delta, y],
              [x + delta, y + delta],
              [x, y + delta],
              [x, y],
            ],
          ],
        },
        properties: { value: i, name: 'Band ' + i },
      }
    }),
  )
}
const river = source('line', [
  {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: [
        [-124, 53.92],
        [-122.799, 53.92],
        [-121, 53.92],
      ],
    },
    properties: {},
  },
])

describe('paper map frames', () => {
  it('fits the density surface, legend and title in separate areas for previously unseen data', () => {
    const s = points()
    const a = analyse(
      s,
      readOptions({ design: 'density', title: 'W'.repeat(100), legendTitle: 'm'.repeat(60), distance: 200 }, s),
      river,
    )
    const { svg, note, statistics } = density(a)
    expect(note).toContain(a.caption)
    expect(note).toContain('EPSG:32610')
    expect(statistics?.scaleBarMetres).toBeGreaterThan(0)
    expect(svg).not.toMatch(/NaN|Infinity/)
    const [, x, y] = svg.match(/<g transform="translate\(([\d.]+) ([\d.]+)\)">/)!.map(Number)
    const [, left, top, w, h] = svg
      .match(/<image x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/)!
      .map(Number)
    const text = [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)<\/text>/g)]
    expect(
      text
        .filter((t) => t[3].startsWith('W'))
        .map((t) => t[3])
        .join(''),
    ).toBe('W'.repeat(100))
    expect(
      text
        .filter((t) => t[3].startsWith('mm'))
        .map((t) => t[3])
        .join(''),
    ).toBe('m'.repeat(60))
    for (const [, tx, ty] of text) {
      expect(+ty < y + top || +tx > x + left + w || +ty > y + top + h).toBe(true)
    }
  })

  it('uses sub-metre units on small polygon datasets and retains escaped legend text', () => {
    const s = grid(0.000001)
    const opts = readOptions(
      { design: 'density', field: 'value', title: 'A < B & C', classField: 'name', legendTitle: 'Observations' },
      s,
    )
    const { svg, statistics } = density(analyse(s, opts))
    expect(statistics?.scaleBarMetres).toBeGreaterThan(0)
    expect(statistics?.scaleBarMetres).toBeLessThan(1)
    expect(svg).toContain('>cm</text>')
    expect(svg).toContain('A &lt; B &amp; C')
    expect(svg).toContain('>Band 3</text>')
    expect(svg).not.toContain('<image')
  })

  it('preserves the historical metric calibration only for an explicit study reference', () => {
    const s = grid()
    const a = analyse(s, readOptions({ design: 'density', field: 'value', title: 'Greater London\nOctober 2015' }, s))
    const out = density(a, { project: (x, y) => [x + 500, y], metresPerUnit: 32.7, description: 'Historical view.' })
    expect(out.svg).toContain('viewBox="0 0 1837 1428"')
    expect(out.svg).toContain('>October 2015</text>')
    expect(out.statistics?.scaleBarMetres).toBe(20000)
    expect(out.note).toContain('Historical view.')
    expect(density(a).statistics?.scaleBarMetres).not.toBe(20000)
  })

  it('clips lines to the cluster panels and shows the same measured extent twice', () => {
    const s = points()
    const a = analyse(s, readOptions({ design: 'clusters', field: 'reading', units: '°C', distance: 86 }, s), river)
    const { svg, note } = clusters(a)
    expect(note).toContain('86 m')
    expect(note).toContain('°C')
    expect(svg).toContain('>No comparison</text>')
    expect(svg).toContain('>No data</text>')
    const outlines = [...svg.matchAll(/<g data-layer="context"><path d="([^"]+)"/g)]
    expect(outlines).toHaveLength(2)
    expect(outlines[0][1]).toBe(outlines[1][1])
    for (const [, x, y] of outlines[0][1].matchAll(/[ML]([\d.-]+),([\d.-]+)/g)) {
      expect(+x).toBeGreaterThanOrEqual(0)
      expect(+x).toBeLessThanOrEqual(780)
      expect(+y).toBeGreaterThanOrEqual(0)
      expect(+y).toBeLessThanOrEqual(398)
    }
    expect(svg).not.toContain('clipPath')
  })

  it('keeps high-precision ranges and long column headings within the first panel', () => {
    const s = points(30)
    for (const [i, f] of s.features.entries()) if (i !== 4) f.properties!.reading = 1e-105 + i * 1e-118
    const a = analyse(
      s,
      readOptions({ design: 'clusters', field: 'reading', distance: 125, legendTitle: 'W'.repeat(60), units: '°C' }, s),
    )
    const { svg, note } = clusters(a)
    const first = svg.split('<g transform="translate(0 427)">')[0]
    const legend = [...first.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>([^<]+)<\/text>/g)]
    expect(legend.at(-1)?.[3]).toBe('No data')
    expect(Math.max(...legend.map((t) => +t[2]))).toBeLessThan(410)
    expect(first).not.toContain('…')
    expect(note).toContain('(°C)')
  })

  it('shows all 50,000 sites in both panels without creating 100,000 SVG nodes', () => {
    const s = points(50000)
    const a = analyse(s, readOptions({ design: 'clusters', field: 'reading', distance: 88 }, s))
    const { svg } = clusters(a)
    expect(svg.match(/<path /g)!.length).toBeLessThan(500)
    expect(svg.match(/Z/g)!.length).toBe(100000)
    expect(svg).not.toMatch(/NaN|Infinity/)
  }, 15000)

  it('preserves the hexagon method and ignores point context outside the frame', () => {
    const s = points()
    const stations = { ...points(2), id: 'context', name: 'Landmarks' }
    stations.features[1].geometry = { type: 'Point', coordinates: [-124, 53.92] }
    const a = analyse(s, readOptions({ design: 'cells', distance: 65 }, s), stations)
    const { svg, note } = cells(a)
    expect(note).toContain('65 m hexagon sides')
    expect(note).toContain('Landmarks')
    expect(svg.match(/<rect /g)).toHaveLength(2)
    expect(svg).toContain('viewBox="0 0 1900 1757"')
  })
})
