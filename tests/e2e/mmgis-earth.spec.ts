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
