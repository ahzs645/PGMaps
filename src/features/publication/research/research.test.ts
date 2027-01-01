import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { inferAttributes } from '@/lib/featureAttributes'
import { simpleStyle } from '@/lib/layerStyle'
import { buildFigure, report } from '../figure'
import { readOptions, type PublicationSource } from '../model'
import { qgisProject } from '../qgis'
import { exceedance } from './distributions'
import { fitMajorAxis } from './regression'
import { classSharePie, shareLayout } from './inset'
import { polygonPaths } from './polygonPaths'

const data = [1, 2, 0, 4, 5].map(
  (x, i): GeoJSON.Feature => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-122.75 + i * 0.005, 53.87 + 0.002 * i] },
    properties: {
      week: i + 1,
      heat: 2 * (i + 1),
      visits: x,
      canopy: 4 - i,
      bank: i === 0 ? '<West&>' : 'East',
      identifier: 'Private station ' + i,
    },
  }),
)
const source: PublicationSource = {
  id: 'points',
  name: 'Valley & river',
  geometry: 'point',
  style: simpleStyle('#009656'),
  features: data,
  attributes: inferAttributes(data),
  credit: 'Local survey.',
}
function render(input: unknown) {
  return buildFigure({ source, options: readOptions(input, source) })
}

describe('paper graphs from new observations', () => {
  it('computes signed standard major axes for each complete pair, showing groups in the SVG', async () => {
    const f = render({
      design: 'regression',
      field: 'heat',
      secondField: 'visits',
      thirdField: 'canopy',
      units: 'K',
      groupField: 'bank',
    })
    const stats = report(f).study!
    expect(stats.statistics).toMatchObject({
      fits: [{ n: 4 }, { n: 5, slope: -2, intercept: 10, r: expect.closeTo(-1, 12) }],
    })
    expect(stats.attribution).toContain('Local survey. Style')
    expect(f.svg).toContain('id="group-key"')
    expect(f.svg).toContain('&lt;West&amp;&gt;')
    expect(f.svg).toContain('log₁₀(x)')
    expect(f.svg.match(/<circle /g)).toHaveLength(9)
    expect(JSON.stringify(stats)).not.toContain('Private station')
    const project = await JSZip.loadAsync(await qgisProject(f.analysis, f.page, f))
    expect(await project.file('research.svg')!.async('string')).toEqual(f.svg)
    expect(await project.file('caption.txt')!.async('string')).toContain(stats.doi)
    const qgs = await project.file('figure.qgs')!.async('string')
    expect(qgs).toContain('attachment:research.svg')
    expect(qgs).toContain('attachment:result.geojson')
    expect(qgs).toContain('Publication map')
    expect(qgs).toContain('Research figure')
  })
  it('refuses undefined slopes and too few independent pairs', () => {
    const rows = [1, 2, 3].map((x) => ({ x, y: 5, color: '#000' }))
    expect(() => fitMajorAxis(rows)).toThrow('varying')
    expect(() => fitMajorAxis(rows.slice(0, 2))).toThrow('three')
    expect(() => render({ design: 'regression', field: 'heat', secondField: 'heat', thirdField: 'canopy' })).toThrow(
      'distinct',
    )
  })
  it('does not split ties or include nonpositive values in log–log probabilities', () => {
    const result = exceedance([10, 10, 100, 0, -5, 1, NaN])
    expect(result.points).toEqual([
      { x: 1, p: 1 },
      { x: 10, p: 0.75 },
      { x: 100, p: 0.25 },
    ])
    expect(result.slope).toBeCloseTo(Math.log10(0.25) / 2, 12)
    expect(() => exceedance([1, 1, 0, -1])).toThrow('distinct')
    const f = render({ design: 'ranks', field: 'visits', secondField: 'heat' })
    expect(f.study?.statistics).toMatchObject({
      curves: [
        { field: 'visits', n: 4, omitted: 1 },
        { field: 'heat', n: 5, omitted: 0 },
      ],
    })
    expect(f.svg).not.toMatch(/NaN|Infinity/)
  })
  it('uses WGS 84 degree axes and preserves all members of a multipart observation', () => {
    const layer = {
      ...source,
      features: [
        {
          ...data[0],
          geometry: {
            type: 'MultiPoint' as const,
            coordinates: [
              [-123, 52],
              [-122, 53],
              [-121, 54],
            ],
          },
        },
      ],
    }
    const f = buildFigure({ source: layer, options: readOptions({ design: 'coordinates' }, layer) })
    expect(f.svg.match(/<circle /g)).toHaveLength(3)
    expect(f.svg).toContain('−122')
    expect(f.study?.statistics).toMatchObject({ marks: 3 })
    expect(report(f).scaleBarMeters).toBeUndefined()
    expect(() => buildFigure({ source, options: f.analysis.options, context: layer })).toThrow('context')
    expect(() => readOptions({ design: 'density' }, layer)).toThrow('geometry')
  })
  it('permits national extent scatterplots without creating a false metric scale', async () => {
    const features = data.map((f, i) => ({
      ...f,
      geometry: { type: 'Point' as const, coordinates: [90 + i * 10, 25 + 3 * i] },
    }))
    const layer = { ...source, features }
    const f = buildFigure({ source: layer, options: readOptions({ design: 'coordinates' }, layer) })
    expect(report(f)).toMatchObject({ crs: 'EPSG:4326', qgisScaleBarMeters: undefined })
    const zip = await JSZip.loadAsync(await qgisProject(f.analysis, f.page, f))
    const qgs = await zip.file('figure.qgs')!.async('string')
    expect(qgs).toContain('Grid in degrees')
    expect(qgs).not.toContain('id="scale"')
    expect(() => buildFigure({ source: layer, options: readOptions({ method: 'kde' }, layer) })).toThrow('UTM')
  })
  it('chooses numeric periods independently of two measurements', () => {
    const { field, secondField, groupField } = readOptions({ design: 'seasonal' }, source)
    expect([field, secondField, groupField]).toEqual(['heat', 'visits', 'week'])
    expect(() => readOptions({ design: 'seasonal', field: 'week' }, source)).toThrow('separate period')
  })
  it('preserves both measurement and significance keys in the live comparison map', () => {
    const f = render({ design: 'clusters', field: 'heat', units: '°C', distance: 510 })
    expect(f.page.measuredLegend?.entries).toEqual(f.analysis.observations?.key)
    expect(f.page.legend.entries).toHaveLength(7)
    expect(f.page.labels.find((item) => item.id === 'observations-key-title')?.text).toBe('Heat (°C)')
    expect(report(f).warnings.join(' ')).toContain('multiple-testing')
  })
})

describe('area-share and polygon artwork', () => {
  it('reproduces the four published percentages while recalculating the sectors on new data', () => {
    const shares = [57.55, 17.25, 10.37, 14.83].map((value, i) => ({ value, label: '<class ' + i + '>' }))
    expect(shareLayout(shares).map((s) => s.percent)).toEqual(['14.83%', '10.37%', '17.25%', '57.55%'])
    const revised = shares.map((s, i) => ({ ...s, value: i === 2 ? 1 : 0 }))
    const svg = classSharePie(revised)
    expect(svg).toContain('100.00%')
    expect(svg).toContain('&lt;class 2&gt;')
    expect(svg).not.toMatch(/57.55%|NaN|Infinity/)
    expect(() => classSharePie(shares.slice(0, 3))).toThrow('four')
    expect(() => classSharePie([...shares.slice(0, 3), { value: 1, label: 'x', color: 'red' }])).toThrow('hex')
  })
  it('splits long contours below the Qt SVG path limit without changing the source geometry', () => {
    const ring = Array.from({ length: 16000 }, (_, i) => [
      100 * Math.cos((i * Math.PI) / 8000),
      100 * Math.sin((i * Math.PI) / 8000),
    ])
    ring.push(ring[0])
    const parts = polygonPaths({ type: 'Polygon', coordinates: [ring] }, (x, y) => [x, y])
    expect(parts.length).toBeGreaterThan(1)
    expect(parts.every((d) => (d.match(/[MLZ]/g)?.length ?? 0) < 14500)).toBe(true)
    expect(ring).toHaveLength(16001)
  })
})
