import { describe, expect, it } from 'vitest'
import { inferAttributes } from '@/lib/featureAttributes'
import { MISSING_COLOR, simpleStyle } from '@/lib/layerStyle'
import { analyse } from '../analysis'
import { readOptions, type PublicationSource } from '../model'
import { metres, type XY } from '../projection'
import { corridor } from './corridor'

function fixture(horizontal = false) {
  const sites: GeoJSON.Feature<GeoJSON.Point>[] = []
  const cells: GeoJSON.Feature<GeoJSON.Polygon>[] = []
  for (let i = 0; i < 17; i++) {
    const x = -122.75 + (horizontal ? 0.007 * i : 0.001 * Math.sin(i / 2))
    const y = 53.9 + (horizontal ? 0.001 * Math.sin(i / 2) : 0.004 * i)
    sites.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [x, y] },
      properties: { label: `Station ${i}` },
    })
    const d = 0.0018
    cells.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [x - d, y - d],
            [x + d, y - d],
            [x + d, y + d],
            [x - d, y + d],
            [x - d, y - d],
          ],
        ],
      },
      properties: { group: i % 2 ? 'River' : 'Park', value: i === 0 ? null : i },
    })
  }
  const source: PublicationSource = {
    id: 'cells',
    name: 'Access',
    credit: 'Synthetic',
    geometry: 'fill',
    features: cells,
    attributes: inferAttributes(cells),
    style: {
      type: 'categories',
      column: 'group',
      categories: [
        { value: 'River', color: '#2040cc' },
        { value: 'Park', color: '#4daf4a' },
      ],
      otherColor: null,
    },
  }
  const context: PublicationSource = {
    id: 'sites',
    name: 'Stops',
    credit: 'Synthetic',
    geometry: 'point',
    features: sites,
    attributes: inferAttributes(sites),
    style: simpleStyle('#1496a4'),
  }
  const options = readOptions({ design: 'corridor', contextLabelField: 'label', legendTitle: 'Area type' }, source)
  return { source, context, options, sites }
}

describe('transit corridor illustration', () => {
  it.each([false, true])('preserves each cell class and fits all stop labels (horizontal %s)', (horizontal) => {
    const { source, context, options } = fixture(horizontal)
    const a = analyse(source, options, context)
    const before = structuredClone(a)
    const figure = corridor(a)
    expect(figure.statistics).toMatchObject({ stationCount: 17, labelsPlaced: 17, labelsOmitted: 0 })
    expect(figure.svg.match(/>Station \d+<\/text>/g)).toHaveLength(17)
    expect(figure.svg).toContain('>Area type</text>')
    for (const key of a.result.key) {
      expect(figure.svg).toContain(`>${key.label}</text>`)
      expect(figure.svg.split(`fill="${key.color}"`)).toHaveLength(3)
    }
    expect(figure.svg).not.toMatch(/<image|<script|NaN|Infinity|undefined/)
    expect(figure.svg).toContain('>WGS 84 / UTM zone 10N</text>')
    expect(a).toEqual(before)
  })

  it('reserves disjoint text panels for crowded stops and identifies omissions', () => {
    const { source, context, options, sites } = fixture()
    sites.forEach((f, i) => {
      f.geometry.coordinates = [-122.75, 53.923 + i * 0.00001]
    })
    const { svg, statistics } = corridor(analyse(source, options, context))
    const calls = svg.split('id="station-callouts">')[1].split('</g>')[0]
    const boxes = Array.from(
      calls.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g),
      (m) => m.slice(1).map(Number),
    )
    expect(boxes.length).toBeGreaterThan(0)
    expect(boxes.length).toBeLessThan(sites.length)
    expect(statistics?.labelsOmitted).toBe(sites.length - boxes.length)
    for (const [i, [x, y, w, h]] of boxes.entries()) {
      for (const [u, v, d, e] of boxes.slice(i + 1)) {
        expect(x + w <= u || u + d <= x || y + h <= v || v + e <= y).toBe(true)
      }
    }
    expect(svg).toContain('>Synthetic</text>')
  })

  it('matches the drawn scale to real station separation even for context outside the polygons', () => {
    const { source, context, options, sites } = fixture()
    sites[0].geometry.coordinates[1] -= 0.04
    const a = analyse(source, options, context)
    const { svg, statistics } = corridor(a)
    const points = Array.from(svg.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)"/g), (m) => [+m[1], +m[2]])
    expect(points).toHaveLength(sites.length + 1) // Includes one legend symbol.
    expect(points.every(([x, y]) => x > 10 && x < 1490 && y > 140 && y < 1360)).toBe(true)
    const dist = (p: number[], q: number[]) => Math.hypot(p[0] - q[0], p[1] - q[1])
    const crs = metres(a.epsg)
    const projected = sites.map((site) => crs.forward(site.geometry.coordinates as XY))
    const scale = dist(projected[0], projected[16]) / dist(points[0], points[16])
    expect(statistics?.metresPerUnit).toBeCloseTo(scale, 4)
    const bars = Array.from(svg.matchAll(/<rect x="[\d.]+" y="1449" width="([\d.]+)"/g), (m) => +m[1])
    expect(bars).toHaveLength(2)
    expect((bars[0] + bars[1]) * scale).toBeCloseTo(Number(statistics?.scaleBarMetres), 2)
  })

  it('keeps missing values visible, escapes text, and reports unprintable labels', () => {
    const { source, context, options, sites } = fixture()
    source.style = {
      type: 'range',
      column: 'value',
      min: 1,
      max: 16,
      classification: 'equal-interval',
      ramp: 'blues',
      breaks: [8],
      colors: ['#e5eff7', '#1d5794'],
    }
    sites[0].properties = { label: '<A & B>' }
    sites[1].properties = { label: 'X'.repeat(500) }
    sites[2].properties = { label: null }
    sites[3].properties = { label: 0 }
    const result = corridor(analyse(source, options, context))
    expect(result.svg).toContain(`fill="${MISSING_COLOR}"`)
    expect(result.svg).toContain('>No data</text>')
    expect(result.svg).toContain('&lt;A &amp; B&gt;')
    expect(result.svg).not.toContain('XXX')
    expect(result.statistics).toMatchObject({ stationCount: 17, labelsPlaced: 15, labelsOmitted: 2 })
    expect(result.note).toContain('2 missing or crowded labels omitted')
    expect(JSON.stringify(result.statistics)).not.toContain('Station')
  })

  it('uses the requested column only, handles multipoints and rejects unsuitable inputs', () => {
    const { source, context, options } = fixture()
    const noLabels = { ...options, contextLabelField: '' }
    const multi: PublicationSource = {
      ...context,
      features: [
        {
          type: 'Feature',
          geometry: {
            type: 'MultiPoint',
            coordinates: [
              [-122.75, 53.9],
              [-122.75, 53.94],
            ],
          },
          properties: { name: 'Private name', label: 'Other name' },
        },
      ],
    }
    const fig = corridor(analyse(source, noLabels, multi))
    expect(fig.statistics).toMatchObject({ stationCount: 2, labelsPlaced: 0, labelsOmitted: 0 })
    expect(fig.svg).not.toMatch(/Private name|Other name/)
    expect(() => corridor(analyse(source, noLabels))).toThrow(/point context/)
    expect(() => corridor(analyse(context, readOptions({}, context)))).toThrow(/polygon/)
  })
})
