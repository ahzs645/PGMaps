import { describe, expect, it } from 'vitest'
import { decode, encode } from 'fast-png'
import { fromArrayBuffer } from 'geotiff'
import JSZip from 'jszip'
import booleanPointInPolygon from '@turf/boolean-point-in-polygon'
import { inferAttributes } from '@/lib/featureAttributes'
import { parseCsvText } from '@/lib/geoFileImport'
import { simpleStyle } from '@/lib/layerStyle'
import { publicationArchive } from './archive'
import { exportFile, pngWithDpi } from './download'
import { buildFigure, report } from './figure'
import { defaultOptions, figureTemplate, PAGES, readTemplate, type Page, type PublicationSource } from './model'
import { metres } from './projection'
import { qgisFiles } from './qgis'

const { collection } = parseCsvText(
  'lat,lon,site,temp\n53.9,-122.7,A,10\n53.91,-122.71,B,20\n53.92,-122.72,C,30\n53.93,-122.73,D,',
)
const source: PublicationSource = {
  id: 'observations',
  geometry: 'point',
  features: collection.features,
  attributes: inferAttributes(collection.features),
  name: 'Stations',
  credit: 'Synthetic example',
  style: simpleStyle('#305571'),
}
const settings = defaultOptions(source)

describe('portable publication outputs', () => {
  it.each(Object.keys(PAGES) as Page[])(
    'fits the %s page, with a true projected scale and an aligned print layout',
    (page) => {
      const figure = buildFigure({
        source,
        options: { ...settings, page, method: 'graduated', field: 'temp', units: '°C', classes: 4 },
      })
      const { width, height } = PAGES[page]
      const { frames, labels, legend, scale, ruler, extent } = figure.page
      expect(frames).toHaveLength(page === 'comparison' ? 2 : 1)
      expect((extent[2] - extent[0]) / frames[0].w).toBeCloseTo(scale, 7)
      expect((extent[3] - extent[1]) / frames[0].h).toBeCloseTo(scale, 7)
      expect(ruler.pixels * scale).toBeCloseTo(ruler.meters, 7)
      for (const box of [...frames, ...labels, legend, ...figure.page.bars]) {
        expect(Math.min(box.x, box.y, box.w, box.h)).toBeGreaterThanOrEqual(0)
        expect(box.x + box.w).toBeLessThanOrEqual(width)
        expect(box.y + box.h).toBeLessThanOrEqual(height)
      }
      expect(figure.svg).toContain(`width="${width}mm" height="${height}mm"`)
      expect(figure.svg).toContain('3 measured / 4 features')
      const { qpt, qgs } = qgisFiles(figure.analysis, figure.page)
      expect(qpt).toContain(`size="${width},${height},mm"`)
      expect(qpt).toContain('name="pgmaps/publication"')
      expect(qgs).toContain('<authid>EPSG:32610</authid>')
      expect(qgs).toContain('&quot;temp&quot; &gt;= 15')
      expect(qgs).toContain('filter="ELSE"')
      expect(qgs).toContain('id="legend"')
      expect(qgs).toContain('id="scale"')
      expect(qgs).toContain('id="north-arrow"')
    },
  )

  it('records NAD83 / BC Albers in the figure, project and report for a regional map', () => {
    const bc = { ...source, features: parseCsvText('lat,lon\n54,-137\n55,-115').collection.features }
    const figure = buildFigure({ source: bc, options: settings })
    const { qgs } = qgisFiles(figure.analysis, figure.page)
    expect(qgs).toContain('<srsid>970</srsid><srid>3005</srid><authid>EPSG:3005</authid>')
    expect(figure.svg).toContain('NAD83 / BC Albers')
    expect(report(figure).crs).toBe('EPSG:3005')
    expect(figure.page.ruler.pixels * figure.page.scale).toBeCloseTo(figure.page.ruler.meters, 7)
  })

  it('uses the polygon outline setting in the live QGIS style and print artwork', () => {
    const feature: GeoJSON.Feature = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [-122, 54],
            [-123, 55],
            [-122, 55],
            [-122, 54],
          ],
        ],
      },
    }
    const polygons: PublicationSource = { ...source, geometry: 'fill', features: [feature], polygonOutline: 'fine' }
    const options = defaultOptions(polygons)
    const fine = buildFigure({ source: polygons, options })
    expect(fine.svg).toContain('stroke-opacity="0.4" stroke-width="0.035"')
    expect(qgisFiles(fine.analysis, fine.page).qgs).toContain('name="outline_width" value="0.035"')
    expect(readTemplate(figureTemplate(options), source).polygonOutline).toBe('fine')
    const clear = buildFigure({ source: polygons, options: { ...options, polygonOutline: 'none' } })
    expect(clear.svg).toContain('stroke="none" stroke-opacity="0" stroke-width="0"')
    expect(qgisFiles(clear.analysis, clear.page).qgs).toContain('name="outline_style" value="no"')
  })

  it('weights polygon shares by area, subtracting holes and keeping feature counts separately', () => {
    function ring(w: number, span: number, south = 53, north = 54) {
      return [
        [w, south],
        [w + span, south],
        [w + span, north],
        [w, north],
        [w, south],
      ]
    }
    const features: GeoJSON.Feature[] = [
      {
        type: 'Feature',
        properties: { risk: 1 },
        geometry: { type: 'Polygon', coordinates: [ring(-124, 1), ring(-123.5, 0.25, 53.25, 53.75).reverse()] },
      },
      { type: 'Feature', properties: { risk: 3 }, geometry: { type: 'Polygon', coordinates: [ring(-123, 3)] } },
    ]
    const polygons: PublicationSource = { ...source, geometry: 'fill', features, attributes: inferAttributes(features) }
    const options = { ...settings, method: 'graduated' as const, field: 'risk', classes: 3, areaShare: true }
    const figure = buildFigure({ source: polygons, options })
    const stats = report(figure)
    expect(stats.classes.map((k) => k.count)).toEqual([1, 0, 1])
    expect(stats.classes[0].areaKm2! / stats.classes[2].areaKm2!).toBeCloseTo(0.875 / 3, 4)
    expect(stats.shareDenominator).toContain('km²')
    expect(figure.svg).toContain('Area share')
    expect(figure.svg).toContain('22.6%')
    expect(qgisFiles(figure.analysis, figure.page).qpt).toContain('77.4%')
    expect(buildFigure({ source: polygons, options: { ...options, areaShare: false } }).svg).toContain('50.0%')
    expect(() => buildFigure({ source, options: { ...settings, areaShare: true } })).toThrow('polygon')
  })

  it('embeds relocatable layers and usable styles, with no workspace IDs or source mutation', async () => {
    const original = structuredClone(source)
    original.features[0].properties!.__devDataId = 'bookkeeping'
    const context = { ...source, id: 'reference', name: 'Reference', credit: 'Reference survey' }
    const figure = buildFigure({
      source: original,
      context,
      options: { ...settings, method: 'hex', page: 'comparison', distance: 550 },
    })
    const zip = await JSZip.loadAsync(await publicationArchive(figure), { checkCRC32: true })
    const project = await JSZip.loadAsync(await zip.file('figure.qgz')!.async('uint8array'), { checkCRC32: true })
    const qgs = await project.file('figure.qgs')!.async('text')
    for (const file of ['result', 'context', 'observations']) {
      const data = await project.file(file + '.geojson')!.async('text')
      expect(qgs).toContain('attachment:' + file + '.geojson')
      expect(data).toBe(await zip.file(file + '.geojson')!.async('text'))
      expect(data).not.toContain('__devDataId')
      expect(await zip.file(file + '.qml')!.async('text')).toContain('RuleRenderer')
    }
    expect(qgs).toContain(await zip.file('figure.qpt')!.async('text'))
    expect(await zip.file('figure.svg')!.async('text')).toContain('Reference survey')
    expect(JSON.parse(await zip.file('methods.json')!.async('text'))).toMatchObject({
      method: 'hex',
      context: { name: 'Reference', count: 4 },
      distanceMeters: 550,
    })
    expect(readTemplate(await project.file('publication.json')!.async('text'), source)).toEqual(figure.analysis.options)
    expect(original.features[0].properties!.__devDataId).toBe('bookkeeping')
    expect((await exportFile(figure, 'data')).extension).toBe('geojson')
  })

  it('round-trips the Float64 grid and preserves separate missing and real values', async () => {
    const figure = buildFigure({
      source,
      options: { ...settings, method: 'idw', page: 'comparison', field: 'temp', distance: 1250, units: '°C' },
    })
    const a = figure.analysis
    if (a.result.kind !== 'raster') throw Error('Expected a surface')
    const grid = a.result.grid
    const file = await exportFile(figure, 'data')
    const tif = await fromArrayBuffer(await file.blob.arrayBuffer())
    const image = await tif.getImage()
    expect(image.getGeoKeys()).toMatchObject({ ProjectedCSTypeGeoKey: 32610, ProjLinearUnitsGeoKey: 9001 })
    expect(image.getOrigin()).toEqual([grid.originX, grid.originY, 0])
    expect(image.getResolution()).toEqual([grid.cellSize, -grid.cellSize, 0])
    expect(image.getGDALNoData()).toBeNaN()
    const values = await image.readRasters({ interleave: true })
    expect(values).toBeInstanceOf(Float64Array)
    expect(values[0]).toBeNaN()
    const sample = grid.values.findIndex((v) => v !== null)
    expect(values[sample]).toBe(grid.values[sample])
    expect(a.observations!.style).toMatchObject({
      type: 'range',
      column: 'temp',
      breaks: a.result.style.breaks,
      colors: a.result.style.colors,
    })
    expect(figure.svg).toContain('Missing measurement')
    expect(figure.svg).toContain('data:image/png;base64,')
    expect(figure.svg).not.toContain('href="http')
    expect(report(figure)).toMatchObject({
      field: 'temp',
      units: '°C',
      count: 4,
      used: 3,
      omitted: 1,
      shareDenominator: 'valid pixels',
    })
    expect(JSON.stringify(report(figure))).not.toContain('coordinates')
  })

  it.each(['quartic', 'gaussian'] as const)(
    'keeps %s KDE colours after QGIS rounds discrete upper bounds on save',
    (kernel) => {
      const { analysis, page } = buildFigure({
        source,
        options: { ...settings, method: 'kde', kernel, distance: 1150 },
      })
      const layer = analysis.result
      if (layer.kind !== 'raster') throw Error('Expected a surface')
      const qml = qgisFiles(analysis, page).layers.get(layer)!.qml
      const stops = Array.from(qml.matchAll(/<item alpha="255" [^>]*value="([^"]+)"/g), (m) =>
        Number(Number(m[1]).toPrecision(15)),
      )
      expect(stops).toHaveLength(layer.key.length)
      let mismatches = 0
      layer.grid.values.forEach((v, i) => {
        const k = layer.indices[i]
        if (v !== null && k >= 0 && (v > stops[k] || (k > 0 && v <= stops[k - 1]))) mismatches++
      })
      expect(mismatches).toBe(0)
    },
  )

  it('wraps long categorical names before letting an optional share chart hide their differences', () => {
    const names = [
      'Actions for Achieving Air Zone CAAQS',
      'Actions for Preventing CAAQS Exceedance',
      'Actions for Preventing Air Quality Deterioration',
      'Actions for Keeping Clean Areas Clean',
    ]
    const sites = structuredClone(source)
    for (const [i, feature] of sites.features.entries()) feature.properties!.site = names[i]
    sites.style = {
      type: 'categories',
      column: 'site',
      categories: names.map((value, i) => ({ value, color: ['#a50026', '#f46d43', '#fee08b', '#a6d96a'][i] })),
      otherColor: null,
    }
    const figure = buildFigure({ source: sites, options: { ...settings, chart: true } })
    const { legend, scaleY } = figure.page
    expect(legend.entries.map((entry) => entry.label.replace(/\n/g, ' '))).toEqual(names)
    expect(legend.y + legend.h).toBeLessThan(scaleY)
    expect(figure.warnings).toContain('Share chart omitted to keep category names legible.')
    expect(figure.svg).toContain('>Deterioration</text>')
    const { qgs } = qgisFiles(figure.analysis, figure.page)
    expect(qgs).toContain('Actions for Preventing Air Quality&#10;Deterioration')
    expect(qgs).toContain('Actions for Preventing CAAQS&#10;Exceedance')
    sites.style.categories.forEach((category, i) => {
      category.value = sites.features[i].properties!.site = 'Very long repeated phrase '.repeat(9) + i
    })
    expect(() => buildFigure({ source: sites, options: settings })).toThrow('legend labels look the same')
  })

  it('keeps user text literal in SVG and QGIS labels, legend rows and rule expressions', () => {
    const value = "A $& <x> ' [% 1 + 2 %] long category"
    const changed = structuredClone(source)
    changed.name = 'Untrusted [\u0001% 1 + 2 %]'
    changed.features[0].properties!['class"code'] = value
    changed.style = {
      type: 'categories',
      column: 'class"code',
      categories: [{ value, color: '#1d4ed8' }],
      otherColor: '#ffcc33',
    }
    const figure = buildFigure({ source: changed, options: { ...settings, title: '<script> & [\u0001% 4+4 %]' } })
    expect(figure.svg).not.toContain('<script>')
    expect(figure.svg).toContain('&lt;script&gt;')
    const { qgs, qpt, layers } = qgisFiles(figure.analysis, figure.page)
    expect(qgs).not.toContain('<script>')
    expect(qgs).not.toContain('\u0001')
    expect(qpt).toContain('name="legend/label-0"')
    expect(qpt).not.toContain('labelText="&lt;script&gt; &amp; [%')
    expect(qpt).not.toContain('$/&gt;')
    const style = layers.get(figure.analysis.result)!.qml
    expect(style).toContain('&quot;class&quot;&quot;code&quot;')
    expect(style).toContain('&apos;&apos;')
    expect(style).toContain('[\u200b% 1 + 2 %]')
  })

  it('anchors labels within a concave area and away from its hole', () => {
    const polygon: GeoJSON.Polygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-123.2, 53.9],
          [-123, 53.9],
          [-123, 54.1],
          [-123.2, 54.1],
          [-123.2, 53.9],
        ],
        [
          [-123.15, 53.95],
          [-123.15, 54.05],
          [-123.05, 54.05],
          [-123.05, 53.95],
          [-123.15, 53.95],
        ],
      ],
    }
    const figure = buildFigure({
      source: {
        ...source,
        geometry: 'fill',
        features: [{ type: 'Feature', geometry: polygon, properties: { site: 'Land' } }],
      },
      options: { ...settings, labelField: 'site' },
    })
    const match = figure.svg.match(/<text x="([^"]+)" y="([^"]+)" [^>]*paint-order[^>]*>Land<\/text>/)
    expect(match).toBeTruthy()
    const {
      u,
      scale,
      frames: [frame],
      extent,
    } = figure.page
    const coordinates = metres(figure.analysis.epsg).inverse([
      extent[0] + (+match![1] - frame.x) * scale,
      extent[3] - (+match![2] - frame.y - 3.3 * u * 0.24) * scale,
    ])
    expect(booleanPointInPolygon({ type: 'Point', coordinates }, polygon)).toBe(true)
  })

  it('inserts and replaces physical PNG dimensions without changing pixel data or breaking CRCs', () => {
    const data = Uint8Array.from([32, 100, 180, 255])
    const png = encode({ width: 1, height: 1, channels: 4, data })
    const first = pngWithDpi(png, 300),
      second = pngWithDpi(first, 600)
    expect(first.length).toBe(second.length)
    expect(decode(first, { checkCrc: true }).resolution).toEqual({ x: 11811, y: 11811, unit: 1 })
    const decoded = decode(second, { checkCrc: true })
    expect(decoded.resolution).toEqual({ x: 23622, y: 23622, unit: 1 })
    expect(decoded.data).toEqual(data)
  })
})
