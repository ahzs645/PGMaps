import { describe, expect, it } from 'vitest'
import {
  GeoFileImportError,
  parseCsvRows,
  parseCsvText,
  parseGeoJsonText,
  parseKmlText,
  toFeatureCollection,
} from './geoFileImport'

describe('toFeatureCollection', () => {
  it('flattens collections, bare geometries and geometry collections and skips empty features', () => {
    const { collection, skipped } = toFeatureCollection([
      { type: 'Point', coordinates: [1, 2] },
      {
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: null, properties: {} },
          {
            type: 'Feature',
            properties: { name: 'both' },
            geometry: {
              type: 'GeometryCollection',
              geometries: [
                { type: 'Point', coordinates: [0, 0] },
                {
                  type: 'LineString',
                  coordinates: [
                    [0, 0],
                    [1, 1],
                  ],
                },
              ],
            },
          },
        ],
      },
    ])
    expect(collection.features.map((feature) => feature.geometry.type)).toEqual(['Point', 'Point', 'LineString'])
    expect(collection.features[2].properties).toEqual({ name: 'both' })
    expect(skipped).toBe(1)
  })
})

describe('parseGeoJsonText', () => {
  it('rejects JSON without features', () => {
    expect(() => parseGeoJsonText('{"type":"FeatureCollection","features":[]}')).toThrow(GeoFileImportError)
    expect(() => parseGeoJsonText('nope')).toThrow('not valid JSON')
  })
})

describe('CSV', () => {
  it('reads quoted fields, escaped quotes and embedded newlines', () => {
    expect(parseCsvRows('a,b\n"x, ""y""","multi\nline"\r\n')).toEqual([
      ['a', 'b'],
      ['x, "y"', 'multi\nline'],
    ])
  })

  it('places rows from latitude/longitude columns and keeps numbers numeric', () => {
    const { collection, skipped } = parseCsvText('Name,Lat,Lng,Count,Code\nA,53.9,-122.7,4,007\nB,,,1,1\n')
    expect(skipped).toBe(1)
    expect(collection.features).toHaveLength(1)
    expect(collection.features[0].geometry).toEqual({ type: 'Point', coordinates: [-122.7, 53.9] })
    expect(collection.features[0].properties).toEqual({ Name: 'A', Count: 4, Code: '007' })
  })

  it('explains missing coordinate columns', () => {
    expect(() => parseCsvText('Name,Value\nA,1\n')).toThrow('latitude and longitude')
  })
})

describe('parseKmlText', () => {
  it('reads placemarks with names, extended data and polygons with holes', () => {
    const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
      <Placemark><name>Rink &amp; park</name><ExtendedData><Data name="Surface"><value>Ice</value></Data></ExtendedData>
        <Point><coordinates>-122.7,53.9,0</coordinates></Point></Placemark>
      <Placemark><name>Lot</name><Polygon>
        <outerBoundaryIs><LinearRing><coordinates>0,0 4,0 4,4 0,4 0,0</coordinates></LinearRing></outerBoundaryIs>
        <innerBoundaryIs><LinearRing><coordinates>1,1 2,1 2,2 1,1</coordinates></LinearRing></innerBoundaryIs>
      </Polygon></Placemark>
      <Placemark><name>No geometry</name></Placemark>
    </Document></kml>`
    const { collection, skipped } = parseKmlText(kml)
    expect(skipped).toBe(1)
    expect(collection.features[0].properties).toEqual({ name: 'Rink & park', Surface: 'Ice' })
    expect(collection.features[0].geometry).toEqual({ type: 'Point', coordinates: [-122.7, 53.9] })
    const polygon = collection.features[1].geometry as GeoJSON.Polygon
    expect(polygon.coordinates).toHaveLength(2)
  })

  it.each([
    ['a byte order mark', (kml: string) => `\uFEFF${kml}`],
    ['a blank line before the declaration', (kml: string) => `\n${kml}`],
    [
      'an undeclared gx: element',
      (kml: string) => kml.replace('<Point>', '<gx:balloonVisibility>1</gx:balloonVisibility><Point>'),
    ],
    ['an undeclared xsi: attribute', (kml: string) => kml.replace('<kml ', '<kml xsi:schemaLocation="a b" ')],
    ['an HTML entity', (kml: string) => kml.replace('Camp', 'Camp&nbsp;')],
    ['the KML 2.3 namespace', (kml: string) => kml.replace('kml/2.2', 'kml/2.3')],
    ['a comma after the coordinates', (kml: string) => kml.replace('53.9', '53.9,')],
  ])('opens a file with %s, as Google Earth does', (_what, change) => {
    const kml =
      '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Camp</name><Point><coordinates>-122.7,53.9</coordinates></Point></Placemark></kml>'
    const { collection, skipped } = parseKmlText(change(kml))
    expect(skipped).toBe(0)
    expect(collection.features[0].properties?.name).toBe('Camp')
    expect(collection.features[0].geometry).toEqual({ type: 'Point', coordinates: [-122.7, 53.9] })
  })

  it('closes an open polygon ring, and counts a line with an unreadable vertex as skipped', () => {
    const { collection, skipped } = parseKmlText(
      '<kml><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 0,1 1,1</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark><Placemark><LineString><coordinates>0,0 x,y 1,1</coordinates></LineString></Placemark></kml>',
    )
    expect(collection.features.map((feature) => feature.geometry)).toEqual([
      {
        type: 'Polygon',
        coordinates: [
          [
            [0, 0],
            [0, 1],
            [1, 1],
            [0, 0],
          ],
        ],
      },
    ])
    expect(skipped).toBe(1)
  })
})

describe('KMZ', () => {
  it('reads the doc.kml inside the archive', async () => {
    const { zipSync, strToU8 } = await import('fflate')
    const { kmlFromKmz } = await import('./geoFileImport')
    const kml = '<kml><Placemark><name>A</name><Point><coordinates>-122,54</coordinates></Point></Placemark></kml>'
    const bytes = zipSync({ 'files/other.kml': strToU8('<kml/>'), 'doc.kml': strToU8(kml) })
    expect(kmlFromKmz(bytes)).toBe(kml)
    expect(() => kmlFromKmz(zipSync({ 'a.png': new Uint8Array(1) }))).toThrow('no KML')
  })
})

describe('a dropped folder', () => {
  it('joins a loose shapefile’s parts, passes over ArcGIS’s extras and hands back other files', async () => {
    const { writeShapefile } = await import('./gis/shapefile')
    const { readGeoFiles } = await import('./geoFileImport')
    const parts = writeShapefile({
      name: 'WA009',
      type: 'polygon',
      fields: [{ name: 'BLOCK', type: 'C', length: 10 }],
      features: [
        {
          parts: [
            [
              [-122.8, 53.9],
              [-122.79, 53.9],
              [-122.79, 53.91],
              [-122.8, 53.91],
              [-122.8, 53.9],
            ],
          ],
          attributes: { BLOCK: 'WA009' },
        },
      ],
    })
    const asFile = (name: string, bytes: Uint8Array | string) => new File([bytes as BlobPart], name)
    const byExtension = (ext: string) => Object.entries(parts).find(([name]) => name.toLowerCase().endsWith(ext))![1]
    const folder = [
      asFile('WA009.shp', byExtension('.shp')),
      asFile('WA009.shx', byExtension('.shx')),
      asFile('WA009.DBF', byExtension('.dbf')),
      asFile('WA009.prj', byExtension('.prj')),
      asFile('WA009.sbn', 'index'),
      asFile('WA009.sbx', 'index'),
      asFile('WA009.shp.xml', '<metadata/>'),
      asFile('WA009.shp.LOBBCTSPN.1234.5678.sr.lock', ''),
      asFile('bc_083d047_2_4_3_xyes_8_utm11_2019.laz', 'LASF'),
      asFile('ORPHAN.dbf', byExtension('.dbf')),
    ]
    const read = await readGeoFiles(folder)
    expect(read.collections).toHaveLength(1)
    expect(read.collections[0].name).toBe('WA009')
    expect(read.collections[0].collection.features[0].properties?.BLOCK).toBe('WA009')
    expect(read.passedOver).toHaveLength(5)
    expect(read.unread.map((f) => f.name)).toEqual(['bc_083d047_2_4_3_xyes_8_utm11_2019.laz'])
    expect(read.failures).toEqual([expect.stringContaining('ORPHAN.dbf came without its .shp')])
  })

  it('refuses a .shp without its .prj', async () => {
    const { readGeoFiles } = await import('./geoFileImport')
    const read = await readGeoFiles([new File(['x'], 'A.shp'), new File(['x'], 'A.dbf')])
    expect(read.failures).toEqual([expect.stringContaining('A.shp came without its .prj')])
  })
})
