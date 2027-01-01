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
  it('keeps Earth metadata and typed measurements on a single multipart observation', async () => {
    const { zipSync, strToU8 } = await import('fflate')
    const { readGeoFile } = await import('./geoFileImport')
    const kml = `<kml><Document><Folder><name>River</name>
      <TimeSpan><begin>2021-01</begin><end>2021-12</end></TimeSpan>
      <Placemark id="pair"><ExtendedData><SchemaData schemaUrl="#observations">
        <SimpleData name="district">324</SimpleData><SimpleData name="temperature">12.25</SimpleData>
      </SchemaData></ExtendedData><MultiGeometry>
        <Point><coordinates>-122,53,42</coordinates></Point><Point><coordinates>-123,54,50</coordinates></Point>
      </MultiGeometry></Placemark>
      <Placemark><TimeStamp><when>2021-06-25</when></TimeStamp>
        <ExtendedData><Data name="temperature"><value>NA</value></Data></ExtendedData>
        <Point><coordinates>-122,53</coordinates></Point>
      </Placemark>
      <GroundOverlay/>
    </Folder><Schema id="observations"><SimpleField type="string" name="district"/></Schema></Document></kml>`
    const bytes = zipSync({ 'doc.kml': strToU8(kml) })
    const { collection, skipped } = await readGeoFile(new File([bytes as BlobPart], 'observations.kmz'))
    expect(skipped).toBe(1)
    expect(collection.features).toMatchObject([
      {
        id: 'pair',
        geometry: {
          type: 'MultiPoint',
          coordinates: [
            [-122, 53, 42],
            [-123, 54, 50],
          ],
        },
        properties: { begin: '2021-01', end: '2021-12', folder: 'River', district: '324', temperature: 12.25 },
      },
      { properties: { timestamp: '2021-06-25', folder: 'River', temperature: null } },
    ])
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

describe('research import integrity', () => {
  const point = { type: 'Point', coordinates: [20, 45] }
  const feature = { type: 'Feature', id: '003', properties: { reading: 7 }, geometry: point }
  const json = (value: unknown) => parseGeoJsonText(JSON.stringify(value))
  it('checks declared CRS on collections and geometries before assuming longitude and latitude', () => {
    const crs = (name: string) => ({ type: 'name', properties: { name } })
    for (const name of [
      'EPSG:4326',
      'urn:ogc:def:crs:OGC:1.3:CRS84',
      'urn:ogc:def:crs:EPSG::4326',
      'http://www.opengis.net/def/crs/EPSG/0/4326',
    ]) {
      expect(json({ type: 'FeatureCollection', crs: crs(name), features: [feature] }).collection.features).toEqual([
        feature,
      ])
    }
    expect(() => json({ type: 'FeatureCollection', crs: crs('EPSG:3857'), features: [feature] })).toThrow('WGS 84')
    expect(() => json({ ...feature, geometry: { ...point, crs: crs('EPSG:3005') } })).toThrow('WGS 84')
    expect(() => json({ ...feature, crs: { type: 'EPSG', properties: { code: 32610 } } })).toThrow('WGS 84')
  })
  it('retains original string and zero IDs and rejects rounded numeric identifiers', () => {
    const zero = { ...feature, id: 0 }
    expect(json([feature, zero]).collection.features).toEqual([feature, zero])
    expect(() =>
      parseGeoJsonText('{"type":"Feature","id":9007199254740993,"geometry":{"type":"Point","coordinates":[1,2]}}'),
    ).toThrow('identifiers')
    expect(() => json({ ...feature, properties: { sensorId: 1e20 } })).toThrow('identifiers')
  })
  it('keeps repeated and nested geometry parts of each family under one observation', () => {
    const geometry = {
      type: 'GeometryCollection',
      geometries: [
        point,
        {
          type: 'GeometryCollection',
          geometries: [
            {
              type: 'MultiPoint',
              coordinates: [
                [21, 46],
                [22, 47],
              ],
            },
          ],
        },
        {
          type: 'LineString',
          coordinates: [
            [20, 45],
            [21, 46],
          ],
        },
      ],
    }
    const {
      collection: { features },
    } = json({ ...feature, geometry })
    expect(features).toHaveLength(2)
    expect(features[0]).toEqual({
      ...feature,
      geometry: {
        type: 'MultiPoint',
        coordinates: [
          [20, 45],
          [21, 46],
          [22, 47],
        ],
      },
    })
    expect(features[1].id).toBe('003')
  })
  it('prioritizes named degree coordinates over generic grid columns and rejects nondecimal coordinates', () => {
    const { collection, skipped } = parseCsvText(
      'x,y,Latitude_DD,Longitude_DD,Temp\n7,2,53.91,-122.71,12.3\n1,1,0x10,-122.7,1\n2,2,,100,1',
    )
    expect(collection.features[0]).toEqual({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [-122.71, 53.91] },
      properties: { x: 7, y: 2, Temp: 12.3 },
    })
    expect(skipped).toBe(2)
    expect(parseCsvText('X,Y\n-122.71,53.91').collection.features[0].geometry).toEqual(collection.features[0].geometry)
  })
  it('chooses complete coordinate pairs before mixed axes and preserves unused measurements', () => {
    for (const key of ['lat_dd', 'longitude', 'lng_dd']) {
      const { collection } = parseCsvText(`X,Y,${key},mass\n-122,53,54,3`)
      expect(collection.features[0]).toMatchObject({
        geometry: { type: 'Point', coordinates: [-122, 53] },
        properties: { [key]: 54, mass: 3 },
      })
    }
    for (const header of ['x,lat', 'lon,y']) {
      const { collection } = parseCsvText(`${header}\n-122,53`)
      expect(collection.features[0].geometry).toEqual({ type: 'Point', coordinates: [-122, 53] })
    }
  })
  it('reports duplicate, surplus and unterminated CSV fields instead of overwriting data', () => {
    expect(() => parseCsvText('lat,lon,Temp, temp\n1,2,9,19')).toThrow('duplicate')
    expect(() => parseCsvText('lat,lon,temp\n1,2,9,19')).toThrow('row 2')
    expect(() => parseCsvText('lat,lon,temp\n1,2,"9\n2,3,4')).toThrow('quoted')
  })
  it('handles signed decimals and missing measurements while keeping text, codes and IDs intact', () => {
    const csv =
      'lat,lon,id,siteCode,reading,region\n1,2,9007199254740993,001,+.5,NA\n2,3,17,002,-2.E+1,EU\n3,4,NA,003,NA,NA\n4,5,31,004,+5.0e-3,42'
    const {
      collection: { features },
    } = parseCsvText(csv)
    expect(features.map((f) => f.properties?.reading)).toEqual([0.5, -20, null, 0.005])
    expect(features.map((f) => f.properties?.region)).toEqual(['NA', 'EU', 'NA', 42])
    expect(features.map((f) => f.properties?.id)).toEqual(['9007199254740993', '17', 'NA', '31'])
    expect(features[0].properties?.siteCode).toBe('001')
    expect(parseCsvText('lat,lon,flux\n1,2,+3.5e+21').collection.features[0].properties?.flux).toBe(3.5e21)
  })
  it('reads prefixed KML measurements without treating placemark names or string fields as quantities', () => {
    const kml = `<kml:kml xmlns:kml="http://www.opengis.net/kml/2.2">
      <kml:Schema id="obs"><kml:SimpleField type="string" name="district"/><kml:SimpleField type="double" name="precip"/></kml:Schema>
      <kml:Schema id="another"><kml:SimpleField type="string" name="precip"/></kml:Schema>
      <kml:Placemark id='sample-1'><kml:name>007</kml:name>
        <kml:ExtendedData><kml:Data name='temperature'><kml:value><![CDATA[+1.2e1]]></kml:value></kml:Data>
          <kml:SchemaData schemaUrl="#obs">
            <kml:SimpleData name="precip">.75</kml:SimpleData>
            <kml:SimpleData name="district">123</kml:SimpleData>
          </kml:SchemaData></kml:ExtendedData>
        <kml:Point><kml:coordinates>-123,54,0</kml:coordinates></kml:Point>
      </kml:Placemark></kml:kml>`
    expect(parseKmlText(kml).collection.features[0]).toMatchObject({
      id: 'sample-1',
      properties: { name: '007', temperature: 12, precip: 0.75, district: '123' },
      geometry: { type: 'Point', coordinates: [-123, 54] },
    })
  })
  it('counts a KML multipart placemark once and skips a malformed feature in full', () => {
    const pt = (coords: string) => '<Point><coordinates>' + coords + '</coordinates></Point>'
    const placemarks = [
      '<MultiGeometry>' + pt('20,45') + pt('21,46') + '</MultiGeometry>',
      '<MultiGeometry>' + pt('20,45') + pt('21,') + '</MultiGeometry>',
      pt('0x10,45'),
      pt('20,'),
      pt(',45'),
      pt('181,45'),
      pt('20,-91'),
      pt('20,45 21,46'),
      '<LineString><coordinates>20,45 21, 22,47</coordinates></LineString>',
      '<Polygon><outerBoundaryIs><coordinates>20,45 21,45 21,46 20,45</coordinates></outerBoundaryIs><innerBoundaryIs><coordinates>20, 21, 21, 20,</coordinates></innerBoundaryIs></Polygon>',
    ]
      .map((g) => '<Placemark>' + g + '</Placemark>')
      .join('')
    const { collection, skipped } = parseKmlText('<kml>' + placemarks + '</kml>')
    expect(collection.features).toHaveLength(1)
    expect(collection.features[0].geometry).toEqual({
      type: 'MultiPoint',
      coordinates: [
        [20, 45],
        [21, 46],
      ],
    })
    expect(skipped).toBe(9)
  })
  it('keeps empty KML fields separate and ignores markup inside descriptions', () => {
    const kml = `<kml><Placemark>
      <description><![CDATA[<Point><coordinates>1,2</coordinates></Point>]]></description>
      <ExtendedData><Data name="empty"/><Data name="temp"><value>2</value></Data></ExtendedData>
      <Point><coordinates><![CDATA[12,34]]></coordinates></Point>
    </Placemark></kml>`
    expect(parseKmlText(kml).collection.features[0]).toMatchObject({
      properties: { empty: null, temp: 2 },
      geometry: { type: 'Point', coordinates: [12, 34] },
    })
  })
})
