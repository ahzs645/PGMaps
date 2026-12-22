import { deflateSync, crc32 } from 'node:zlib'
import { test, expect, type Page } from '@playwright/test'
import { albersToLngLat, lngLatToAlbers } from '../../src/lib/geo/bcAlbers'
import { parseCentroids } from '../../src/lib/airphotos/frames'
import { footprints, imageCornersLngLat } from '../../src/lib/airphotos/footprint'
import { openReviewView } from './review-views'

/**
 * Historic air photos at a point, with DataBC's air photo centroids, the thumbnails and the
 * stac-airphoto-bc search stubbed. The frames are synthetic (the catalogue is "Access Only": no record
 * of it is stored): a 1979 film line of three frames over the point, a 2015 digital pair, and a 1990
 * frame 6 km off that must not be listed.
 */
const POINT: [number, number] = [-122.905, 54.2957]

type Spec = { id: number; tag: string; date: string; scale: string; media: string; dx: number; dy: number }
const SPECS: Spec[] = [
  { id: 101, tag: 'bc79189_124', date: '1979-07-12', scale: '1:15840', media: 'Film - BW', dx: -1500, dy: 150 },
  { id: 102, tag: 'bc79189_125', date: '1979-07-12', scale: '1:15840', media: 'Film - BW', dx: 200, dy: 150 },
  { id: 103, tag: 'bc79189_126', date: '1979-07-12', scale: '1:15840', media: 'Film - BW', dx: 1900, dy: 150 },
  { id: 201, tag: 'bcd15001_001', date: '2015-08-03', scale: '', media: 'Digital - Colour', dx: -400, dy: -100 },
  { id: 202, tag: 'bcd15001_002', date: '2015-08-03', scale: '', media: 'Digital - Colour', dx: 400, dy: -100 },
  { id: 301, tag: 'bc90001_001', date: '1990-06-01', scale: '1:15000', media: 'Film - BW', dx: 6000, dy: 6000 },
]
const thumb = (tag: string) => `https://openmaps.gov.bc.ca/thumbs/stub/${tag}_thumb.jpg`

/** The frames, placed round a point. */
const featuresAt = (at: readonly [number, number]) => {
  const [px, py] = lngLatToAlbers(at[0], at[1])
  return SPECS.map((s) => {
    const [roll, frame] = s.tag.split('_')
    const digital = s.media.startsWith('Digital')
    return {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: albersToLngLat(px + s.dx, py + s.dy) },
      properties: {
        AIRP_ID: s.id,
        PHOTO_TAG: s.tag,
        PHOTO_DATE: `${s.date}Z`,
        PHOTO_YEAR: Number(s.date.slice(0, 4)),
        SCALE: s.scale,
        MEDIA: s.media,
        FILM_ROLL: roll,
        FRAME_NUMBER: Number(frame),
        FOCAL_LENGTH: digital ? 100 : 153,
        FLYING_HEIGHT: 3000,
        GROUND_SAMPLE_DISTANCE: digital ? 10 : null,
        THUMBNAIL_IMAGE_URL: thumb(s.tag),
        FLIGHT_LOG_URL: null,
        CAMERA_CALIBRATION_URL: digital ? 'https://openmaps.gov.bc.ca/calibration/40112365_2015.zip' : null,
      },
    }
  })
}
const FEATURES = featuresAt(POINT)
const [px, py] = lngLatToAlbers(POINT[0], POINT[1])

/** A 96 x 64 PNG, dark at its top-left, so a misplaced or mis-turned picture is visible. */
function png(): Buffer {
  const w = 96
  const h = 64
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = y * (w * 3 + 1) + 1 + x * 3
      const v = x < 16 && y < 16 ? 20 : 120 + ((x * 3 + y * 2) % 100)
      raw[o] = v
      raw[o + 1] = v
      raw[o + 2] = v
    }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([len, body, crc])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

async function stub(page: Page, features = FEATURES) {
  const asked: string[] = []
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs*', async (route) => {
    const body = new URLSearchParams(route.request().postData() ?? '')
    asked.push(body.get('typeNames') ?? '')
    const answer =
      body.get('typeNames')?.includes('AIMG_PHOTO_CENTROIDS_SP') && !Number(body.get('startIndex')) ? features : []
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ type: 'FeatureCollection', features: answer }),
    })
  })
  await page.route('https://openmaps.gov.bc.ca/thumbs/**', (route) =>
    route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png() }),
  )
  await page.route('https://images.a11s.one/**', (route) =>
    route.fulfill({
      contentType: 'application/geo+json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ type: 'FeatureCollection', features: [], links: [] }),
    }),
  )
  return asked
}

type Drape = { url?: string; coordinates?: number[][] } | null
/** The drape source's url and corners, and where the chosen point's marker and lon/lat land on screen. */
async function drape(page: Page) {
  return page.evaluate((point) => {
    const container = document.querySelector('.maplibregl-map')
    if (!container) return null
    const key = Object.keys(container).find((k) => k.startsWith('__reactFiber$'))
    if (!key) return null
    type Map = import('maplibre-gl').Map
    type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    let fiber = (container as unknown as Record<string, Fiber>)[key]
    for (let d = 0; fiber && d < 200; d++, fiber = fiber.return!)
      for (let hook = fiber.memoizedState, n = 0; hook && n < 40; hook = hook.next, n++) {
        const value = hook.memoizedState
        const map =
          value && typeof value === 'object' && 'current' in value ? value.current : (value as Map | undefined)
        if (typeof map?.getLayer !== 'function') continue
        const source = (map.getSource('airphoto-drape')?.serialize() ?? null) as Drape
        const at = map.project(point)
        const rect = map.getCanvas().getBoundingClientRect()
        return { source, layer: Boolean(map.getLayer('airphoto-drape')), point: [rect.left + at.x, rect.top + at.y] }
      }
    return null
  }, POINT)
}

const metres = (a: number[], b: number[]) => {
  const [ax, ay] = lngLatToAlbers(a[0], a[1])
  const [bx, by] = lngLatToAlbers(b[0], b[1])
  return Math.hypot(ax - bx, ay - by)
}

test('air photos over a point: listed by year, pictured, and laid on the map at their footprint', async ({ page }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  const asked = await stub(page)
  await page.goto(`/dev/forestry/airphotos?at=${POINT.join(',')}`)

  // Read on arrival: two years hold the point, oldest first; the 1990 frame 8.5 km off is not listed.
  const years = page.getByTestId('airphoto-years')
  await expect(years.locator('li')).toHaveCount(2, { timeout: 120_000 })
  expect(await years.locator('li').evaluateAll((li) => li.map((l) => l.getAttribute('data-year')))).toEqual([
    '1979',
    '2015',
  ])
  await expect(page.getByTestId('airphoto-summary')).toContainText('6 frames read')
  expect(asked.filter((t) => t.includes('AIMG_PHOTO_CENTROIDS_SP')).length).toBeGreaterThan(0)

  // The best 1979 frame is the one whose centre is nearest the point: _125, not the line's ends.
  const y1979 = years.locator('li[data-year="1979"]')
  await expect(y1979).toContainText('bc79189_125')
  await y1979.getByRole('button').first().click()
  const detail = page.getByTestId('airphoto-year-detail')
  const picture = detail.getByTestId('airphoto-picture')
  await expect(picture.locator('img')).toHaveJSProperty('complete', true)
  expect(await picture.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(96)
  await expect(detail.getByTestId('airphoto-rotation-note')).toContainText('No rotation is measured')
  await expect(detail).toContainText('thumbnail pixel about')

  // On the map: the thumbnail on the estimated footprint, the corners the library computes.
  await detail.getByRole('button', { name: 'Show on the map' }).click()
  const frames = parseCentroids(FEATURES)
  const fp = footprints(frames).find((f) => f.frameId === 102)!
  await expect.poll(async () => (await drape(page))?.source?.url).toBe(thumb('bc79189_125'))
  const shown = (await drape(page))!
  const corners = shown.source!.coordinates!
  const expected = imageCornersLngLat(fp, 0)
  corners.forEach((c, i) => expect(metres(c, expected[i])).toBeLessThan(0.5))
  // And, independent of it: a 1:15840 film frame is 9 in x 15840 = 3621 m a side, centred on its centroid.
  const centre = albersToLngLat(px + 200, py + 150)
  const mid = [corners.reduce((s, c) => s + c[0], 0) / 4, corners.reduce((s, c) => s + c[1], 0) / 4]
  expect(metres(mid, centre)).toBeLessThan(1)
  for (let i = 0; i < 4; i++) expect(Math.abs(metres(corners[i], corners[(i + 1) % 4]) - 3621)).toBeLessThan(3)
  // The marker sits on the point.
  const marker = await page.getByTestId('airphoto-point').boundingBox()
  expect(marker).not.toBeNull()
  expect(
    Math.hypot(marker!.x + marker!.width / 2 - shown.point[0], marker!.y + marker!.height / 2 - shown.point[1]),
  ).toBeLessThan(3)

  // A quarter turn moves the picture's top edge to the next side of the footprint.
  await detail.getByRole('button', { name: 'Turn the picture a quarter clockwise' }).click()
  await expect(detail.getByTestId('airphoto-picture')).toHaveAttribute('data-rotation', '90')
  await expect
    .poll(async () => metres((await drape(page))!.source!.coordinates![0], imageCornersLngLat(fp, 90)[0]))
    .toBeLessThan(0.5)
  await page.screenshot({ path: 'test-results/dev-airphotos-1979.png' })

  // The digital year: fly's measured mapping, the 2015 pair's footprint at 17310 x 11310 px of 10 cm.
  await years.locator('li[data-year="2015"]').getByRole('button').first().click()
  await expect(page.getByTestId('airphoto-year-detail').getByTestId('airphoto-rotation-note')).toContainText(
    'digital frames',
  )
  await page.getByTestId('airphoto-year-detail').getByRole('button', { name: 'Show on the map' }).click()
  await expect.poll(async () => (await drape(page))?.source?.url).toContain('bcd15001_00')
  const digital = (await drape(page))!.source!.coordinates!
  const sides = [0, 1, 2, 3].map((i) => metres(digital[i], digital[(i + 1) % 4])).sort((a, b) => a - b)
  expect(Math.abs(sides[0] - 1131)).toBeLessThan(2)
  expect(Math.abs(sides[3] - 1731)).toBeLessThan(2)
})

/** The road designer's export with one crossing, inside the sample's Block 1. */
const CROSSING: [number, number] = [-122.76502, 53.99251]
const designerExport = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: {
        kind: 'crossing-review',
        register_format: 'pgmaps-designer-crossing/v1',
        register_id: 'mapped:c1',
        alignment_id: 'road-1',
        road: 'Spur 3',
        chainage_m: 240,
        station: '0+240.0',
        register_source: 'both',
        stream: 'Tributary',
        structure_kind: 'culvert',
      },
      geometry: { type: 'Point', coordinates: CROSSING },
    },
  ],
})

test('a crossing’s air photos are read on a click and the reviewer’s mark dates it', async ({ page }) => {
  test.setTimeout(300_000)
  await page.setViewportSize({ width: 1440, height: 1000 })
  const asked = await stub(page, featuresAt(CROSSING))
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await page.getByRole('tab', { name: 'Review' }).click()
  await openReviewView(page, 'Streams')
  const crossings = page.getByTestId('block-planning-crossings')
  await crossings.getByLabel('Read the road designer’s GeoJSON export').setInputFiles({
    name: 'spur3.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(designerExport),
  })
  await crossings.getByTestId('crossing-read-designer').getByRole('button', { name: 'Add', exact: true }).click()
  const record = page.getByTestId('crossing-crossing-1')
  const photos = record.getByTestId('crossing-airphotos')

  // Nothing is read until the reviewer asks.
  await expect(photos).toBeVisible()
  expect(asked.filter((t) => t.includes('AIMG_PHOTO_CENTROIDS_SP'))).toHaveLength(0)
  await photos.getByRole('button', { name: 'Read air photos' }).click()
  const years = photos.getByTestId('airphoto-years')
  await expect(years.locator('li')).toHaveCount(2)
  await years.locator('li[data-year="1979"]').getByRole('button').first().click()
  await expect(photos.getByTestId('airphoto-picture').locator('img')).toHaveJSProperty('complete', true)

  // The mark is the reviewer's sighting, and it dates the crossing.
  const marks = photos.getByRole('group', { name: 'The crossing in this picture' })
  await marks.getByRole('button', { name: 'Not there' }).click()
  await expect(marks.getByRole('button', { name: 'Not there' })).toHaveAttribute('aria-pressed', 'true')
  const dating = record.getByTestId('crossing-dating')
  await expect(dating).toContainText('1979-07-12 · Air photo · absent · bc79189_125 (AIRP_ID 102)')
  await expect(dating).not.toContainText('· read')
  await page.screenshot({ path: 'test-results/block-planning-crossing-airphotos.png' })
})
