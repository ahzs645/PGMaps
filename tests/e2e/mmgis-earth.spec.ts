import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strToU8, zipSync, unzipSync, strFromU8 } from 'fflate'
import { encode } from 'fast-png'
import { openMission, readMission } from './mmgis-helpers'

const png = encode({
  width: 2,
  height: 2,
  channels: 4,
  data: new Uint8Array([255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255, 255, 0, 0, 255]),
})
const xml = `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2" xmlns:extra="urn:pgmaps:example">
<Document><name>Crew return</name>
<Folder><name>Plans</name><TimeSpan><begin>2000</begin><end>2010</end></TimeSpan>
<GroundOverlay><name>Scan</name><Icon><href>files/map.png</href></Icon><LatLonBox><north>54</north><south>53.7</south><east>-122.4</east><west>-123</west></LatLonBox></GroundOverlay>
<ScreenOverlay><name>Legend</name><Icon><href>files/map.png</href></Icon><screenXY x="0.5" y="0.5"/><size x="48" y="32" xunits="pixels" yunits="pixels"/></ScreenOverlay>
<Placemark id="point"><name>Station</name><description><![CDATA[<img src="https://probe.invalid/image">]]></description><Style><IconStyle><Icon><href>files/map.png</href></Icon></IconStyle></Style>
<Point><coordinates>-122.8,53.9,57</coordinates></Point><extra:unknown value="saved"/></Placemark></Folder>
<NetworkLink><name>Survey</name><Link><href>https://probe.invalid/survey.kml</href></Link></NetworkLink>
<gx:Tour><name>Fly</name><gx:Playlist><gx:FlyTo><gx:duration>0.2</gx:duration><LookAt><longitude>12</longitude><latitude>30</latitude><range>1000</range></LookAt></gx:FlyTo></gx:Playlist></gx:Tour>
</Document></kml>`

test('opens Earth documents without remote requests and saves edits with the KMZ members', async ({ page }) => {
  test.setTimeout(120000)
  const requests: string[] = []
  await page.route('https://probe.invalid/**', (route) => {
    requests.push(route.request().url())
    return route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      body: '<kml><Placemark><name>Linked marker</name><Point><coordinates>12,30</coordinates></Point></Placemark></kml>',
    })
  })
  const errors = await openMission(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Add data').click()
  await page.getByLabel('Choose files to upload').setInputFiles({
    name: 'crew.kmz',
    mimeType: 'application/vnd.google-earth.kmz',
    buffer: Buffer.from(zipSync({ 'doc.kml': strToU8(xml), 'files/map.png': png })),
  })
  await expect(button('Save KMZ')).toBeVisible()
  const legend = page.getByRole('img', { name: 'Legend', exact: true })
  await expect(legend).toBeVisible()
  await expect.poll(async () => (await readMission(page)).map.sources.some((s) => s.includes('image'))).toBe(true)
  await button('Hide Plans').click()
  await expect(legend).toBeHidden()
  await button('Show Plans').click()
  await expect(legend).toBeVisible()
  await page.getByLabel('Filter by KML time').check()
  await page.getByLabel('Search places').fill('Station')
  await button('Inspect Station').click()
  await page.getByLabel('Place name').fill('New & surveyed')
  await button('Apply changes').click()
  await button('Edit Point 1').click()
  await page.getByLabel('Move vertex 1', { exact: true }).press('ArrowRight')
  await button('Finish vertices').click()
  expect(requests).toEqual([])
  const downloaded = page.waitForEvent('download')
  await button('Save KMZ').click()
  const result = unzipSync(await readFile(await (await downloaded).path()))
  const text = strFromU8(result['doc.kml'])
  expect(text).toContain('New &amp; surveyed')
  expect(text).toContain('<extra:unknown value="saved"/>')
  expect(text).toContain(',57</coordinates>')
  expect(text).not.toContain('-122.8,53.9,57')
  expect(result['files/map.png']).toEqual(png)
  await page.getByLabel('Search places').clear()
  await button('Inspect Survey').click()
  await button('Load HTTPS link').click()
  await expect(button('Inspect Linked marker')).toBeVisible()
  expect(requests).toEqual(['https://probe.invalid/survey.kml'])
  await button('Inspect Fly').click()
  await button('Play tour · 1 views').click()
  await expect.poll(async () => (await readMission(page)).map.camera.center[0]).toBeCloseTo(12)
  expect(errors).toEqual([])
})

test('pauses at TourControl, previews visibility, seeks, resumes and exports camera stops', async ({ page }) => {
  test.setTimeout(120000)
  const errors = await openMission(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  const move = (lon: number, seconds: number) =>
    `<gx:FlyTo><gx:duration>${seconds}</gx:duration><gx:flyToMode>smooth</gx:flyToMode><LookAt><longitude>${lon}</longitude><latitude>53.9</latitude><tilt>65</tilt><range>2600</range></LookAt></gx:FlyTo>`
  const tour = `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document>
    <Folder id="plots"><name>Plots</name></Folder>
    <gx:Tour><name>Journey</name><gx:Playlist>${move(-122.8, 0)}
    <gx:AnimatedUpdate><gx:duration>0.1</gx:duration><Update><targetHref/><Change><Folder targetId="plots"><visibility>0</visibility></Folder></Change></Update></gx:AnimatedUpdate>
    <gx:Wait><gx:duration>0.25</gx:duration></gx:Wait><gx:TourControl><gx:playMode>pause</gx:playMode></gx:TourControl>
    ${move(-122.6, 1.5)}</gx:Playlist></gx:Tour></Document></kml>`
  await button('Earth').click()
  await page
    .getByLabel('Choose Earth documents')
    .setInputFiles({ name: 'trip.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(tour) })
  await button('Inspect Journey').click()
  await button('Play tour · 2 views').click()
  await expect(button('Resume tour')).toBeVisible()
  await expect(button('Show Plots')).toBeVisible()
  await expect(page.getByLabel('Tour position', { exact: true })).toHaveValue('250')
  const saved = page.waitForEvent('download')
  await button('Save KML').click()
  expect(await readFile(await (await saved).path(), 'utf8')).toBe(tour)
  await page.getByLabel('Tour position', { exact: true }).press('Home')
  await expect(button('Hide Plots')).toBeVisible()
  await button('Resume tour').click()
  await expect(button('Show Plots')).toBeVisible()
  await button('Resume tour').click()
  await expect(button('Play tour · 2 views')).toBeVisible()
  await expect(button('Hide Plots')).toBeVisible()
  await expect.poll(async () => (await readMission(page)).map.camera.center[0]).toBeCloseTo(-122.6, 3)
  const pitch = async () => ((await readMission(page)).map.camera as { pitch?: number }).pitch
  await expect.poll(pitch).toBeCloseTo(65)
  await page.getByText('Tour steps and export').click()
  const json = page.waitForEvent('download')
  await button('Download PGMaps tour').click()
  const stops = JSON.parse(await readFile(await (await json).path(), 'utf8')).stops
  expect(stops[0]).toMatchObject({ holdMs: 250, transitionMs: 1500, pose: { lng: -122.8 } })
  expect(stops[1].pose.lng).toBeCloseTo(-122.6)
  expect(stops[1].pose.pitch).toBeCloseTo(65)
  await button('Inspect Plots').click()
  await expect.poll(pitch).toBeCloseTo(60)
  expect(errors).toEqual([])
})

test('loads an approved SuperOverlay only on demand and retains the last view on failure', async ({ page }) => {
  test.setTimeout(120000)
  const requests: string[] = []
  let fail = false
  await page.route('https://*.example.invalid/**', async (route) => {
    const url = new URL(route.request().url())
    requests.push(url.href)
    const headers = { 'access-control-allow-origin': '*' }
    if (fail) return route.fulfill({ status: 503, headers })
    if (url.pathname.endsWith('.png')) return route.fulfill({ headers, body: Buffer.from(png) })
    const body =
      url.pathname === '/root.kml'
        ? '<kml><Document><NetworkLink><name>Tile</name><Link><href>tiles/child.kml</href></Link></NetworkLink><NetworkLink><Link><href>https://other.example.invalid/foreign.kml</href></Link></NetworkLink></Document></kml>'
        : '<kml><GroundOverlay><name>Loaded tile</name><Icon><href>../sheet.png</href></Icon><LatLonBox><north>54</north><south>53</south><west>-123</west><east>-122</east></LatLonBox></GroundOverlay></kml>'
    return route.fulfill({ headers, body })
  })
  const errors = await openMission(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Earth').click()
  const link =
    '<kml><NetworkLink><name>Sheet</name><Link><href>https://maps.example.invalid/root.kml</href><viewRefreshMode>onStop</viewRefreshMode><viewRefreshTime>1</viewRefreshTime></Link></NetworkLink></kml>'
  await page
    .getByLabel('Choose Earth documents')
    .setInputFiles({ name: 'survey.kml', mimeType: 'application/vnd.google-earth.kml+xml', buffer: Buffer.from(link) })
  await button('Inspect Sheet').click()
  expect(requests).toEqual([])
  await button('Load HTTPS link').click()
  await expect(button('Inspect Tile')).toBeVisible()
  expect(requests).toEqual(['https://maps.example.invalid/root.kml'])
  await page.getByLabel(/Load visible links/).check()
  await page.getByLabel(/Send map bounds/).check()
  await button('Refresh link').click()
  await expect(button('Inspect Loaded tile')).toBeVisible()
  expect(new URL(requests[1]).searchParams.get('BBOX')?.split(',')).toHaveLength(4)
  expect(requests.slice(2)).toEqual([
    'https://maps.example.invalid/tiles/child.kml',
    'https://maps.example.invalid/sheet.png',
  ])
  const layers = async () => (await readMission(page)).map.sources.filter((id) => id.includes('image'))
  await expect.poll(layers).toHaveLength(1)
  await page.getByLabel(/Refresh 1s after moving/).check()
  await button('Zoom to Sheet').click()
  await expect.poll(() => requests.length, { timeout: 15000 }).toBe(7)
  expect(new URL(requests[4]).searchParams.get('BBOX')).not.toBe(new URL(requests[1]).searchParams.get('BBOX'))
  await page.getByLabel(/Refresh 1s after moving/).uncheck()
  fail = true
  await button('Refresh link').click()
  await expect(page.getByText(/last successful response/)).toBeVisible()
  await expect(button('Inspect Loaded tile')).toBeVisible()
  await expect.poll(layers).toHaveLength(1)
  await button('Unload').click()
  await expect.poll(layers).toHaveLength(0)
  expect(errors).toEqual([])
})

test('places a local glTF with a separate buffer, changes its altitude mode and saves both files', async ({ page }) => {
  test.setTimeout(120000)
  const errors = await openMission(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
  await button('Earth').click()
  await button('New KML').click()
  const binary = Buffer.from(new Float32Array([0, 0, 0, 100, 0, 0, 0, 100, 0]).buffer)
  const scene = {
    asset: { version: '2.0' },
    buffers: [{ uri: 'triangle.bin', byteLength: 36 }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [100, 100, 0] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
  }
  await page.getByLabel('Choose local 3D model').setInputFiles([
    { name: 'trial.gltf', mimeType: 'model/gltf+json', buffer: Buffer.from(JSON.stringify(scene)) },
    { name: 'triangle.bin', mimeType: 'application/octet-stream', buffer: binary },
  ])
  await button('Inspect trial.gltf').click()
  const hasModel = () =>
    page.evaluate(() => {
      const el = document.querySelector('.maplibregl-map')!
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'))!
      // Custom WebGL layers are omitted by getStyle(). Check the live layer order.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (let f = (el as any)[key]; f; f = f.return) {
        for (let hook = f.memoizedState; hook; hook = hook.next) {
          const value = hook.memoizedState
          const map = value?.current ?? value
          if (typeof map?.getLayersOrder === 'function')
            return map.getLayersOrder().some((id: string) => id.startsWith('earth-model-'))
        }
      }
      return false
    })
  await expect.poll(hasModel, { timeout: 30000 }).toBe(true)
  await page.getByText(/Model placement ·/).click()
  await page.getByLabel('altitude', { exact: true }).fill('120')
  await page.getByRole('combobox', { name: /Altitude mode/ }).click()
  await page.getByRole('option', { name: 'Absolute elevation' }).click()
  await page.getByLabel('heading', { exact: true }).fill('90')
  await button('Apply changes').click()
  await expect(page.getByText(/120 m · absolute · heading 90/)).toBeVisible()
  await expect.poll(hasModel).toBe(true)
  const saved = page.waitForEvent('download')
  await button('Save KMZ').click()
  const files = unzipSync(await readFile(await (await saved).path()))
  expect(files['models/model-1/triangle.bin']).toEqual(new Uint8Array(binary))
  expect(JSON.parse(strFromU8(files['models/model-1/model-1.gltf']))).toEqual(scene)
  expect(strFromU8(files['doc.kml'])).toContain('<altitudeMode>absolute</altitudeMode>')
  expect(errors).toEqual([])
})
