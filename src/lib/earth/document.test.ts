import { describe, it, expect, vi } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { parseKmlText } from '../geoFileImport'
import { archiveBytes, assetPath, kmlText, readArchive } from './archive'
import { indexDocument, subtree, vectors, visibleAt } from './document'
import { addLayer, addModel, updateModel, edit, groundArchive, newDocument, setGeometry } from './edit'
import { fetchLink, networkUrl } from './network'
import { inRegion, screenStyle } from './presentation'
import { appendTour, tourFor, toPose } from './time'
import { setField, KML, GX } from './xml'

const kml = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="${KML}" xmlns:gx="${GX}" xmlns:ex="urn:extra">${body}</kml>`
const point = '<Point><altitudeMode>absolute</altitudeMode><coordinates>-122,54,70</coordinates></Point>'
const open = async (body: string) => indexDocument(await readArchive('map.kml', strToU8(kml(body))))
const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 11])

describe('Earth document fidelity', () => {
  it('preserves raw bytes, extension elements, CDATA, styles, namespaced headers and every unrelated file', async () => {
    const text = kml(`<NetworkLinkControl><message>Keep</message></NetworkLinkControl><Document id="doc">
     <Style id="original"><LineStyle><color>ff0000ff</color><width>5</width></LineStyle><IconStyle><Icon><href>files/p%20one.png</href></Icon></IconStyle></Style>
     <StyleMap id="normal"><Pair><key>normal</key><styleUrl>#original</styleUrl></Pair></StyleMap>
     <Folder><visibility>0</visibility><Folder><Placemark id="site"><ex:name>Other</ex:name>
     <!-- survey --><description><![CDATA[<img src="unsafe">]]></description>
     <styleUrl>#normal</styleUrl><Style><LineStyle><width>3</width></LineStyle></Style>
     <ExtendedData><SchemaData><SimpleData name="tree">Fir</SimpleData></SchemaData></ExtendedData>
     <MultiGeometry>${point}<LineString><coordinates>1,1,10 2,2,20</coordinates></LineString></MultiGeometry>
     <ex:verbatim attr="1"/></Placemark></Folder></Folder></Document>`)
    const original = zipSync({ 'doc.kml': strToU8(text), 'files/p one.png': bytes, 'other.xml': strToU8('<extra/>') })
    const archive = await readArchive('map.kmz', original)
    const book = indexDocument(archive)
    expect(await archiveBytes(archive)).toEqual(original)
    const site = book.places.at(-1)!
    expect(site).toMatchObject({
      depth: 3,
      visible: true,
      active: false,
      asset: 'files/p one.png',
      symbol: { line: 'rgba(255,0,0,1)', width: 3 },
      data: { tree: 'Fir' },
    })
    expect(site.parts[0].altitudeMode).toBe('absolute')
    expect(vectors(subtree(book, book.places[1])).features).toHaveLength(2)
    const next = edit(archive, site, (el) => {
      setField(el, 'name', 'North & west')
      setGeometry(el, 1, {
        type: 'LineString',
        coordinates: [
          [5, 1, 10],
          [2, 2, 20],
        ],
      })
    })
    expect(kmlText(archive)).toBe(text)
    const saved = await readArchive('map.kmz', await archiveBytes(next))
    const output = kmlText(saved)
    for (const kept of [
      '<ex:name>Other</ex:name>',
      '<!-- survey -->',
      '<ex:verbatim attr="1"/>',
      '<NetworkLinkControl>',
      '<name>North &amp; west</name>',
      '<![CDATA[<img src="unsafe">]]>',
      'id="site"',
      '<styleUrl>#normal</styleUrl>',
      point,
      '5,1,10 2,2,20',
    ])
      expect(output).toContain(kept)
    expect(saved.files.get('files/p one.png')).toEqual(bytes)
    expect(saved.files.get('other.xml')).toEqual(archive.files.get('other.xml'))
    const reopened = indexDocument(saved)
    expect(
      indexDocument(edit(saved, reopened.places[1], (el) => setField(el, 'visibility', '1'))).places.at(-1)?.active,
    ).toBe(true)
  })
  it('edits polygon holes without flattening or moving the original placemark', async () => {
    const book = await open(
      '<Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>0,0 1,0 1,1 0,0</coordinates></LinearRing></outerBoundaryIs><innerBoundaryIs><LinearRing><coordinates>0.4,0.2 0.5,0.2 0.4,0.1 0.4,0.2</coordinates></LinearRing></innerBoundaryIs></Polygon></Placemark>',
    )
    const shape = book.places[0].parts[0].geometry
    if (shape.type !== 'Polygon') throw Error('Expected polygon')
    shape.coordinates[1][1][0] = 0.6
    const archive = edit(book.archive, book.places[0], (el) => setGeometry(el, 0, shape))
    expect(indexDocument(archive).places[0].parts[0].geometry).toEqual(shape)
  })
  it('inherits spans and date precision, including offsets and an open end', async () => {
    const book =
      await open(`<Document><Folder><TimeSpan><begin>2001</begin><end>2002</end></TimeSpan><Placemark><TimeStamp><when>2001-05</when></TimeStamp>${point}</Placemark></Folder>
     <Placemark><TimeStamp><when>2001-12-01T01:00:00+01:00</when></TimeStamp>${point}</Placemark>
     <Placemark><TimeSpan><begin>2002</begin></TimeSpan>${point}</Placemark></Document>`)
    expect(visibleAt(book.places[2], Date.parse('2001-05-31'))).toBe(true)
    expect(visibleAt(book.places[2], Date.parse('2001-06-01'))).toBe(false)
    expect(visibleAt(book.places[3], Date.parse('2001-12-01'))).toBe(true)
    expect(visibleAt(book.places[1], Date.parse('2002'))).toBe(false)
    expect(visibleAt(book.places[4], Date.parse('2026'))).toBe(true)
  })
  it('counts three skipped images in the vector-only path and retains all three in Earth', async () => {
    const body = `<Document>${'<GroundOverlay><LatLonBox><north>4</north><east>2</east><south>0</south><west>0</west></LatLonBox></GroundOverlay>'.repeat(3)}<Placemark>${point}</Placemark></Document>`
    expect(parseKmlText(kml(body)).skipped).toBe(3)
    const book = await open(body)
    expect(book.places.filter((n) => n.corners)).toHaveLength(3)
    expect(book.places[1].corners).toEqual([
      [0, 4],
      [2, 4],
      [2, 0],
      [0, 0],
    ])
  })
  it('handles quads, rotated images and screen origins', async () => {
    const book = await open(`<Document>
    <GroundOverlay><gx:LatLonQuad><coordinates>0,0 2,0 3,4 0,4</coordinates></gx:LatLonQuad></GroundOverlay>
    <GroundOverlay><LatLonBox><north>1</north><south>-1</south><west>-1</west><east>1</east><rotation>90</rotation></LatLonBox></GroundOverlay>
    <ScreenOverlay><screenXY x="2" y="1" xunits="insetPixels" yunits="fraction"/><size x="100" xunits="pixels" y="0"/></ScreenOverlay></Document>`)
    expect(book.places[1].corners).toEqual([
      [0, 4],
      [3, 4],
      [2, 0],
      [0, 0],
    ])
    expect(book.places[2].corners![0][1]).toBeCloseTo(-1)
    expect(screenStyle(book.places[3].el)).toMatchObject({
      left: 'calc(100% - 2px)',
      bottom: '100%',
      width: '100px',
      height: 'auto',
    })
  })
  it('exports a georeferenced PNG with the correct corner order and reopens the archive', async () => {
    const a = groundArchive(
      'A & B',
      [
        [-125, 56],
        [-120, 56],
        [-120, 52],
        [-125, 52],
      ],
      bytes,
    )
    const book = indexDocument(await readArchive(a.name, await archiveBytes(a)))
    expect(book.places[1]).toMatchObject({
      corners: [
        [-125, 56],
        [-120, 56],
        [-120, 52],
        [-125, 52],
      ],
      asset: 'rectified.png',
    })
    expect(book.archive.files.get('rectified.png')).toEqual(bytes)
  })
  it('keeps unrenderable records and presents coordinate, ID, style and region warnings', async () => {
    const book = await open(
      '<Document id="dup"><Style id="dup"/><Placemark><styleUrl>#missing</styleUrl><Region><Lod><minLodPixels>50</minLodPixels><maxLodPixels>10</maxLodPixels></Lod></Region><Point><coordinates>1,91</coordinates></Point></Placemark></Document>',
    )
    expect(book.warnings.join(' ')).toMatch(/Duplicate XML IDs/)
    expect(book.warnings.join(' ')).toMatch(/style reference/)
    expect(book.warnings.join(' ')).toMatch(/level of detail/)
    expect(book.warnings.join(' ')).toMatch(/Invalid coordinates/)
    expect(book.places[1].parts).toHaveLength(0)
    expect(kmlText(book.archive)).toContain('1,91')
  })
  it('imports drawings, retains existing names and appends models without a path collision', async () => {
    const book = await open(`<Placemark><name>Existing</name>${point}</Placemark>`)
    const copy = edit(book.archive, undefined, (el) => addLayer(el, 'Plans', vectors(book.places)))
    const a = addModel(copy, 'one.dae', bytes, [-120, 53])
    const b = addModel(a, 'two.dae', bytes, [-121, 53])
    expect(indexDocument(b).places.filter((n) => n.parts.length)).toHaveLength(2)
    expect(indexDocument(b).places.at(-1)?.model).toMatchObject({
      center: [-121, 53],
      href: 'models/model-2.dae',
      mode: 'relativeToGround',
    })
    expect(b.files.get('models/model-1.dae')).toEqual(bytes)
    const moved = edit(b, indexDocument(b).places.at(-1), (el) => updateModel(el, { heading: 90, altitude: 16, x: 2 }))
    expect(indexDocument(moved).places.at(-1)?.model).toMatchObject({
      heading: 90,
      altitude: 16,
      scale: [2, 1, 1],
      href: 'models/model-2.dae',
    })
  })
  it('round trips PGMaps poses and FlyTo/Wait timing', () => {
    const a = { lng: -125, lat: 54, zoom: 12, bearing: 30, pitch: 45 },
      b = { ...a, lng: -123 }
    const archive = edit(newDocument(), undefined, (el) =>
      appendTour(
        el,
        'Survey',
        [
          { pose: a, holdMs: 1000, transitionMs: 3000 },
          { pose: b, holdMs: 2000, transitionMs: 0 },
        ],
        800,
      ),
    )
    const tour = indexDocument(archive).places[1]
    const timeline = tourFor(tour.steps, a, 800)
    expect(timeline.durationMs).toBe(6000)
    expect(timeline.poseAt(5000).lng).toBeCloseTo(-123)
    expect(toPose(tour.steps[0].view!, 800).zoom).toBeCloseTo(12)
  })
})

describe('archive and network boundaries', () => {
  it('follows local tiles only in region, resolves parent paths and terminates cycles', async () => {
    const files = zipSync({
      'doc.kml': strToU8(
        kml(
          '<NetworkLink><Region><LatLonAltBox><north>3</north><south>1</south><west>1</west><east>3</east></LatLonAltBox><Lod><minLodPixels>2</minLodPixels></Lod></Region><Link><href>tiles/t.kml</href></Link></NetworkLink>',
        ),
      ),
      'tiles/t.kml': strToU8(
        kml(
          '<Document><GroundOverlay><Icon><href>../scan.png</href></Icon></GroundOverlay><NetworkLink><Link><href>../doc.kml</href></Link></NetworkLink></Document>',
        ),
      ),
      'scan.png': bytes,
    })
    const a = await readArchive('a.kmz', files)
    expect(indexDocument(a, { inView: () => false }).places).toHaveLength(1)
    const book = indexDocument(a, { inView: (box) => inRegion(box, box, ([x, y]) => ({ x, y })) })
    expect(book.places[2].asset).toBe('scan.png')
    expect(book.warnings.join()).toMatch(/Cyclic/)
    const changed = edit(a, book.places[2], (el) => setField(el, 'name', 'Edited tile'))
    expect(kmlText(changed)).toEqual(kmlText(a))
    expect(kmlText(changed, 'tiles/t.kml')).toContain('Edited tile')
  })
  it('rejects unsafe ZIP paths, DTDs, malformed XML and invalid entities', async () => {
    await expect(readArchive('file.kmz', zipSync({ '../doc.kml': bytes }))).rejects.toThrow(/unsafe path/)
    for (const url of ['../escape', 'https://a.test/', '//server/a', 'data:text/xml,s', '%2e%2e/escape'])
      expect(assetPath('doc.kml', url)).toBeUndefined()
    for (const xml of ['<!DOCTYPE kml><kml/>', '<kml><Folder></kml>', '<kml>&broken;</kml>'])
      expect(() =>
        indexDocument({ name: 'test', zipped: false, root: 'a', files: new Map([['a', strToU8(xml)]]) }),
      ).toThrow()
  })
  it('never fetches on open and only fetches explicitly requested HTTPS links', async () => {
    const fetcher = vi.fn(async () => new Response(kml(`<Placemark>${point}</Placemark>`)))
    vi.stubGlobal('fetch', fetcher)
    try {
      for (const url of ['http://example.com', 'https://user@host.test/', 'file:///a'])
        expect(networkUrl(url)).toBeUndefined()
      const book = await open('<NetworkLink><Link><href>https://example.com/doc.kml</href></Link></NetworkLink>')
      expect(fetcher).not.toHaveBeenCalled()
      const loaded = await fetchLink(book.places[0].href, new AbortController().signal)
      expect(fetcher).toHaveBeenCalledWith(
        expect.any(URL),
        expect.objectContaining({ credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }),
      )
      const linked = indexDocument(book.archive, { remote: new Map([['0', loaded]]) })
      expect(linked.places).toHaveLength(2)
      expect(() => edit(book.archive, linked.places[1], () => {})).toThrow(/read only/)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
