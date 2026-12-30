import { describe, expect, it, vi, afterEach } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import { readArchive, archiveBytes, kmlText } from './archive'
import { indexDocument, pictureBytes } from './document'
import { addModel, edit, newDocument, updateModel } from './edit'
import { modelAsset, modelResource } from './modelResources'
import { fetchLink, linkRequest, linkedTiles, refreshAfter } from './network'
import { tourFor } from './time'

const kml = (content: string) =>
  `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2">${content}</kml>`
async function open(body: string) {
  return indexDocument(await readArchive('earth.kml', strToU8(kml(body))))
}
const original = { lng: 0, lat: 0, bearing: 0, zoom: 14, pitch: 0 }
const move = (lon: number, mode = 'smooth', seconds = 1, roll = 0) =>
  `<gx:FlyTo><gx:duration>${seconds}</gx:duration><gx:flyToMode>${mode}</gx:flyToMode><Camera><longitude>${lon}</longitude><latitude>0</latitude><altitude>1000</altitude><roll>${roll}</roll></Camera></gx:FlyTo>`
const tour = (s: string) => `<gx:Tour><gx:Playlist>${s}</gx:Playlist></gx:Tour>`
describe('Earth tour compatibility', () => {
  it('plays cuts, interpolates roll and position across the date line and distinguishes smooth moves from bounces', async () => {
    const book = await open(tour(move(179, 'smooth', 0, 175) + move(-179, 'smooth', 1, -175) + move(-177)))
    const t = tourFor(book.places[0].steps, original, 800)
    expect(t.poseAt(0).lng).toBe(179)
    expect(Math.abs(t.poseAt(500).lng)).toBeGreaterThan(179)
    expect(Math.abs(t.poseAt(500).roll!)).toBeGreaterThan(175)
    expect(t.poseAt(1000).roll).toBe(-175)
    expect(t.poseAt(1010).lng - t.poseAt(990).lng).toBeGreaterThan(0.03)
    const bounce = await open(tour(move(100, 'bounce')))
    expect(tourFor(bounce.places[0].steps, original, 800).poseAt(500).zoom).toBeCloseTo(Math.log2(360 / 100))
  })
  it('schedules delayed cues, pauses and visibility without adding hold time or writing into source XML', async () => {
    const commands = `<gx:SoundCue><href>speech.wav</href><gx:delayedStart>0.3</gx:delayedStart></gx:SoundCue>
      <gx:AnimatedUpdate><gx:duration>0.4</gx:duration><Update><targetHref/><Change><Folder targetId="set"><visibility>0</visibility></Folder></Change></Update><gx:delayedStart>0.1</gx:delayedStart></gx:AnimatedUpdate>
      ${move(10)}<gx:TourControl><gx:playMode>pause</gx:playMode></gx:TourControl><gx:Wait><gx:duration>2</gx:duration></gx:Wait>${move(12)}`
    const body = `<Document><Folder id="set"><Placemark><Point><coordinates>1,2</coordinates></Point></Placemark></Folder>${tour(commands)}</Document>`
    const book = await open(body)
    const t = tourFor(book.places.at(-1)!.steps, original, 800)
    expect(t.durationMs).toBe(4000)
    expect(t.pauses).toEqual([1000])
    expect(t.sounds).toEqual([{ at: 300, href: 'speech.wav' }])
    expect(t.poseAt(2500).lng).toBe(10)
    expect(t.stops[0]).toMatchObject({ holdMs: 2000, transitionMs: 1000 })
    const preview = (at: number) =>
      indexDocument(book.archive, { preview: { archive: book.archive, path: 'doc.kml', flags: t.visibilityAt(at) } })
    expect(preview(500).places[2].active).toBe(false)
    expect(preview(499).places[2].active).toBe(true)
    expect(indexDocument(book.archive).places[2].active).toBe(true)
    expect(kmlText(book.archive)).toEqual(kml(body))
  })
  it('preserves updates targeting another file without executing them', async () => {
    const body = tour(
      '<gx:AnimatedUpdate><Update><targetHref>other.kml</targetHref><Change><Placemark targetId="site"><visibility>0</visibility></Placemark></Change></Update></gx:AnimatedUpdate>',
    )
    const book = await open(body)
    expect(tourFor(book.places[0].steps, original, 800).changes).toEqual([])
    expect(book.warnings.join()).toMatch(/preserved without playback/)
  })
})

const network = (href: string, options = '', region = '') =>
  `<NetworkLink>${region}<Link><href>${href}</href>${options}</Link></NetworkLink>`
const icon = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const rootUrl = 'https://example.test/a/root.kml'
const signal = new AbortController().signal
afterEach(() => vi.unstubAllGlobals())
describe('opt-in HTTPS links and image tiles', () => {
  it('shares only requested parameters on opt-in, scaling the bounds and keeping existing queries', async () => {
    const [node] = (
      await open(
        network(
          rootUrl + '?id=4',
          '<viewRefreshMode>onStop</viewRefreshMode><viewRefreshTime>0.2</viewRefreshTime><viewBoundScale>2</viewBoundScale><httpQuery>size=[horizPixels]&amp;version=[kmlVersion]</httpQuery>',
        ),
      )
    ).places
    expect(node.viewDelay).toBe(1000)
    expect(linkRequest(node.el)).toBe(rootUrl + '?id=4')
    const view = { west: 1, south: 4, east: 5, north: 8, width: 400, height: 250, lng: 3, lat: 6, bearing: 0, pitch: 0 }
    const url = new URL(linkRequest(node.el, view))
    expect(Object.fromEntries(url.searchParams)).toEqual({ id: '4', BBOX: '-1,2,7,10', size: '400', version: '2.2' })
    const explicitEmpty = (await open(network(rootUrl, '<viewRefreshMode>onStop</viewRefreshMode><viewFormat/>')))
      .places[0]
    expect(linkRequest(explicitEmpty.el, view)).toBe(rootUrl)
    const unknown = (await open(network(rootUrl, '<viewFormat>x=[other]</viewFormat>'))).places[0]
    expect(() => linkRequest(unknown.el, view)).toThrow(/Unsupported/)
  })
  it('resolves relative images, skips cycles and foreign origins, respects regions and reuses recently visible files', async () => {
    const region =
      '<Region><LatLonAltBox><north>2</north><south>1</south><east>2</east><west>1</west></LatLonAltBox></Region>'
    const { archive } = await open(
      `<Document>${network('tile/child.kml', '', region)}${network('https://other.test/private')}${network('http://example.test/down')}</Document>`,
    )
    const tile = kml(
      `<Document>${network('../root.kml')}<GroundOverlay><Icon><href>../image.png</href></Icon><LatLonBox><north>2</north><south>1</south><east>2</east><west>1</west></LatLonBox></GroundOverlay></Document>`,
    )
    const fetcher = vi.fn(async (url: URL) => (url.pathname.endsWith('png') ? new Response(icon) : new Response(tile)))
    vi.stubGlobal('fetch', fetcher)
    await linkedTiles(archive, rootUrl, () => false, signal)
    expect(fetcher).not.toHaveBeenCalled()
    const result = await linkedTiles(archive, rootUrl, () => true, signal)
    expect(result.skipped).toBe(3)
    const again = await linkedTiles(archive, rootUrl, () => true, signal, result.cache)
    expect(fetcher.mock.calls.map(([url]) => url.href)).toEqual([
      'https://example.test/a/tile/child.kml',
      'https://example.test/a/image.png',
    ])
    const indexed = indexDocument(again.archive)
    expect(indexed.warnings.join()).not.toContain('missing assets')
    expect(pictureBytes(indexed.places.find((n) => n.kind === 'GroundOverlay')!)).toEqual(icon)
    expect(archive.linked).toBeUndefined()
  })
  it('respects KML expiry, the server minimum and the refresh floor', async () => {
    const archiveBody = kml(
      '<NetworkLinkControl><minRefreshPeriod>90</minRefreshPeriod><expires>2030-01-01T00:00:00Z</expires></NetworkLinkControl><Folder/>',
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(archiveBody, { headers: { Expires: 'Sat, 01 Jan 2050 00:00:00 GMT' } })),
    )
    const archive = await fetchLink(rootUrl, signal)
    const loadedAt = archive.timing!.loadedAt
    expect(archive.timing?.expires).toBe(Date.parse('2030-01-01T00:00:00Z'))
    expect(refreshAfter({ refresh: 30, onExpire: false }, archive, loadedAt)).toBe(90000)
    expect(refreshAfter({ refresh: 30, onExpire: false }, archive, loadedAt + 85000)).toBe(30000)
    const timing = { loadedAt, minimum: 0, expires: loadedAt + 61000 }
    expect(refreshAfter({ refresh: 0, onExpire: true }, { ...archive, timing }, loadedAt)).toBe(61000)
    expect(
      refreshAfter({ refresh: 0, onExpire: true }, { ...archive, timing: { ...timing, expires: NaN } }, loadedAt),
    ).toBeUndefined()
  })
  it('caps parallelism and the file count, and honours cancellation before starting', async () => {
    const { archive } = await open(
      '<Document>' + Array.from({ length: 75 }, (_, i) => network(i + '.kml')).join('') + '</Document>',
    )
    let active = 0,
      peak = 0
    const fetcher = vi.fn(async () => {
      active++
      peak = Math.max(peak, active)
      await Promise.resolve()
      active--
      return new Response(kml('<Folder/>'))
    })
    vi.stubGlobal('fetch', fetcher)
    await expect(linkedTiles(archive, rootUrl, () => true, AbortSignal.abort())).rejects.toThrow()
    expect(fetcher).not.toHaveBeenCalled()
    const scene = await linkedTiles(archive, rootUrl, () => true, signal)
    expect(scene.skipped).toBe(11)
    expect(peak).toBe(3)
    expect(fetcher).toHaveBeenCalledTimes(64)
  })
  it('does not resolve missing relative content of a KMZ against its host', async () => {
    const archive = await readArchive('survey.kmz', zipSync({ 'doc.kml': strToU8(kml(network('missing.kml'))) }))
    const fetcher = vi.fn()
    vi.stubGlobal('fetch', fetcher)
    await linkedTiles(archive, rootUrl, () => true, signal)
    expect(fetcher).not.toHaveBeenCalled()
  })
})
describe('model placement and packaged resources', () => {
  it('edits the chosen nested model, resolves its aliases relative to KML and leaves the first model alone', async () => {
    const body = `<Placemark><MultiGeometry><Model><Link><href>models/a.dae</href></Link></Model>
      <MultiGeometry><Model><Link><href>models/b.dae</href></Link><ResourceMap><Alias><targetHref>textures/clay.png</targetHref><sourceHref>../wall%20colour.png</sourceHref></Alias></ResourceMap></Model></MultiGeometry></MultiGeometry></Placemark>`
    const a = await readArchive(
      'both.kmz',
      zipSync({
        'survey/doc.kml': strToU8(kml(body)),
        'survey/models/a.dae': icon,
        'survey/models/b.dae': icon,
        'survey/textures/clay.png': icon,
      }),
    )
    const place = indexDocument(a).places[0]
    expect(place.models).toHaveLength(2)
    const edited = edit(a, place, (el) => updateModel(el, { altitude: 12, heading: 34, tilt: 12, z: 3 }, 'absolute', 1))
    const reopened = await readArchive('saved.kmz', await archiveBytes(edited))
    const next = indexDocument(reopened).places[0]
    expect(next.models[0]).toEqual(place.models[0])
    expect(next.models[1]).toMatchObject({ mode: 'absolute', altitude: 12, heading: 34, tilt: 12, scale: [1, 1, 3] })
    const asset = { ...next, model: next.models[1] }
    expect(modelResource(asset, '../wall colour.png')).toEqual(icon)
    expect(modelAsset(asset, '../wall colour.png')).toBeInstanceOf(Blob)
    for (const path of ['../../../escape.png', 'https://unsafe.test/tex.png', 'file:///x.png'])
      expect(() => modelAsset(asset, path)).toThrow()
    expect(kmlText(edited)).toMatch(/<altitudeMode>absolute.*<Location>.*<Orientation>.*<Scale>.*<Link>.*<ResourceMap>/)
  })
  it('keeps duplicate buffer names in separate model directories and rejects invalid poses and file paths', async () => {
    const first = addModel(newDocument(), 'a.gltf', strToU8('{}'), [1, 2], new Map([['part.bin', icon]]))
    const second = addModel(first, 'b.gltf', strToU8('{}'), [2, 3], new Map([['part.bin', strToU8('second')]]))
    const [a, b] = indexDocument(second).places.slice(1)
    expect(modelResource({ ...a, model: a.model! }, 'part.bin')).toEqual(icon)
    expect(modelResource({ ...b, model: b.model! }, 'part.bin')).toEqual(strToU8('second'))
    const invalid: Record<string, number>[] = [
      { tilt: -1 },
      { roll: 181 },
      { x: 0 },
      { latitude: 91 },
      { heading: 361 },
    ]
    for (const values of invalid) expect(() => edit(second, b, (el) => updateModel(el, values))).toThrow()
    expect(() => addModel(first, 'c.gltf', icon, [1, 2], new Map([['../part.bin', icon]]))).toThrow()
  })
})
