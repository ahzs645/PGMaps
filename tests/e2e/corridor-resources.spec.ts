import { expect, test, type Page } from '@playwright/test'
import type { Map } from 'maplibre-gl'
import { encode } from 'fast-png'
import { writeArrayBuffer } from 'geotiff'
import { graphs, openFigure } from './figure-menu'

declare global {
  interface Window {
    resourceMap: Map
  }
}

test.use({
  serviceWorkers: 'block',
  deviceScaleFactor: 0.5,
  viewport: { width: 1100, height: 720 },
})
test.setTimeout(225_000)
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const tile = Buffer.from(
    encode({ width: 256, height: 256, data: new Uint8Array(256 * 256 * 3).fill(128), channels: 3 }),
  )
  for (const url of [
    '**/World_Imagery/MapServer/tile/**',
    '**/elevation-tiles-prod/terrarium/**',
    'https://openmaps.gov.bc.ca/**',
  ]) {
    await page.route(url, (route) => route.fulfill({ contentType: 'image/png', body: tile }))
  }
})

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function open(page: Page, params: string) {
  await page.goto('/dev/corridor?view=' + params, { waitUntil: 'domcontentloaded' })
  await expect(page.getByTestId('resource-explorer')).toBeVisible({ timeout: 100_000 })
  // Read MapLibre through the same container hook as the shared map-efficiency tests.
  await page.waitForFunction(
    () => {
      const container = document.querySelector('.maplibregl-map')
      if (!container) return false
      const key = Object.keys(container).find((k) => k.startsWith('__reactFiber$'))
      if (!key) return false
      type Hook = { memoizedState?: unknown; next?: Hook }
      type Fiber = { memoizedState?: Hook; return?: Fiber }
      let fiber: Fiber | undefined = (container as unknown as Record<string, Fiber>)[key]
      for (let n = 0; fiber && n < 100; fiber = fiber.return, n++) {
        for (let h = fiber.memoizedState, i = 0; h && i < 50; h = h.next, i++) {
          const item = h.memoizedState
          const map = (item && typeof item === 'object' && 'current' in item ? item.current : item) as Map | undefined
          if (typeof map?.queryRenderedFeatures === 'function' && map.isStyleLoaded()) {
            window.resourceMap = map
            return true
          }
        }
      }
      return false
    },
    null,
    { timeout: 50000 },
  )
}

test('the mine map, geology, table, gallery, measurements and model use the same site', async ({ page }) => {
  await open(page, 'mining')
  await expect(page.getByText(/25 mines · 23 projects/)).toBeVisible()
  const stops = page.getByRole('navigation', { name: 'Featured locations' })
  await expect(stops.getByRole('link')).toHaveCount(5)
  await expect(stops.getByRole('link', { name: 'Open Mount Milligan terrain model' })).toHaveAttribute(
    'href',
    /view=tabletop&model=milligan&site=1&layers=water,service/,
  )
  await page.waitForFunction(() => {
    const map = window.resourceMap
    return (
      !map.isMoving() &&
      map.getSource('circle-shared-resource-sites') &&
      map.isSourceLoaded('circle-shared-resource-sites')
    )
  })
  const target = await page.evaluate(() => {
    const map = window.resourceMap
    const p = map.project([-124.031, 55.118])
    return { x: p.x, y: p.y }
  })
  await page.locator('canvas.maplibregl-canvas').click({ position: target })
  await expect(page).toHaveURL(/feature=mount-milligan/)
  await expect(page.getByText(/Early Jurassic syenitic/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open terrain model' })).toHaveAttribute(
    'href',
    /view=tabletop&model=milligan&site=1&layers=water,service/,
  )
  await button(page, 'View bedrock at this mine').click()
  await expect(page).toHaveURL(/mode=geology/)
  await expect(page.getByRole('link', { name: 'Open terrain model' })).toHaveAttribute(
    'href',
    /view=tabletop&model=milligan&site=1&surface=bedrock/,
  )
  await expect(page).toHaveURL(/feature=mount-milligan/)
  await button(page, 'View mine and products').click()
  await expect(page).toHaveURL(/feature=mount-milligan/)
  await button(page, 'Next record').click()
  await expect(page.getByRole('heading', { name: 'Willow Creek' })).toBeVisible()
  await page.getByTestId('resource-scene').getByRole('button', { name: 'Layers' }).click()
  await page.getByTestId('resource-layers').getByRole('button', { name: 'Major mine permitted areas' }).click()
  await expect(page.locator('[data-gallery-layer="major-mine-permits"]')).toBeVisible()
  await button(page, 'Close Layers').click()
  await button(page, 'Measure').click()
  const canvas = page.locator('canvas.maplibregl-canvas')
  await canvas.click({ position: { x: 210, y: 190 } })
  await canvas.click({ position: { x: 340, y: 250 } })
  await button(page, 'Finish line').click()
  await expect(page.getByText('Measurement complete')).toBeVisible()
  await expect(page.getByText('Turn on 3D terrain for an elevation profile.')).toBeVisible()
  await button(page, 'Close measure').click()
  await button(page, 'Whole province').click()
  await button(page, 'Bedrock').click()
  await expect(page.getByText('25 mine locations', { exact: true })).toBeVisible()
  await button(page, 'Open table').click()
  await expect(page.getByLabel('Data table pane')).toBeVisible()
})

test('dated outlines, live fire reports and service failures remain separate', async ({ page }) => {
  let calls = 0
  const outlines: string[] = []
  page.on('request', (r) => {
    if (/\/perimeters(?:-[-\w]+)?\.json$/i.test(r.url())) outlines.push(r.url())
  })
  await page.route('https://services6.arcgis.com/**/BCWS_ActiveFires_PublicView/**', (route) => {
    if (++calls !== 2) return route.fulfill({ status: 503 })
    return route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [-122, 54] },
            properties: {
              FIRE_YEAR: 2025,
              FIRE_TYPE: 'Fire',
              FIRE_NUMBER: 'X70000',
              FIRE_STATUS: 'Being Held',
              INCIDENT_NAME: 'Test location',
              CURRENT_SIZE: 27,
            },
          },
        ],
      },
    })
  })
  await open(page, 'forests&mode=fires&fire=perimeters&year=2023')
  await expect(page.getByText(/^248 perimeters/)).toBeVisible()
  await page.waitForFunction(() => !!window.resourceMap.getSource('fill-shared-resource-fire-perimeters'))
  expect(calls).toBe(0)
  expect(outlines).toHaveLength(1)
  await button(page, '2017').click()
  await expect(page).toHaveURL(/year=2017/)
  await expect(page.getByText(/^89 perimeters/)).toBeVisible()
  expect(outlines).toHaveLength(1)
  await button(page, 'Current').click()
  await expect(page.getByText(/Refresh unavailable/)).toBeVisible()
  await expect(page.getByText(/4 of 1,482 reports/)).toBeVisible()
  await expect(button(page, 'Next year')).toHaveCount(0)
  await button(page, 'Refresh status').click()
  await expect(page.getByText(/1 location shown · 1 active report/)).toBeVisible()
  await button(page, 'Refresh status').click()
  await expect(page.getByText(/Refresh unavailable/)).toBeVisible()
  await expect(page.getByText(/1 location shown · 1 active report/)).toBeVisible()
  expect(calls).toBe(3)
  await button(page, 'Incidents').click()
  await expect(page.getByText(/^252 fires/)).toBeVisible()
  expect(outlines).toHaveLength(1)
})

test('the 2026 snapshot includes closed reports and does not query Current or historical outlines', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.resourceType() === 'fetch') requests.push(r.url())
  })
  await open(page, 'forests&mode=fires&fire=season')
  const heading = page.getByText('1,482 fires · 477,829 ha reported')
  await expect(heading).toBeVisible()
  await expect(page.getByText(/1,347 under 10 ha · 4 still open/)).toBeVisible()
  await expect(button(page, 'Next year')).toHaveCount(0)
  await expect(button(page, 'Refresh status')).toHaveCount(0)
  await page.getByRole('button', { name: /^Out\s*1,478$/ }).click()
  await expect(page.getByText('4 fires · 165,954 ha reported')).toBeVisible()
  await button(page, 'Pear Lake').click()
  await expect(page).toHaveURL(/feature=2026-C40983/)
  await expect(page.getByRole('region', { name: 'Selected record' })).toContainText('Under Control')
  await button(page, 'Show all').click()
  await expect(heading).toBeVisible()
  await page.getByRole('textbox', { name: 'Find a record' }).fill('G10971')
  await expect(page.getByRole('button', { name: /Tagai Lake.*0\.001 ha/ })).toBeVisible()
  expect(
    requests.filter((url) => /BCWS_ActiveFires|\/(?:fires|perimeters|small-(?:incidents|outlines))[-.]/.test(url)),
  ).toEqual([])
  expect(requests.filter((url) => /\/reports-2026(?:-[-\w]+)?\.json$/.test(url))).toHaveLength(1)
})

test('an empty cause selection keeps the year slider and exports only after a cause returns', async ({ page }) => {
  await open(page, 'forests&mode=fires&year=2023&groups=Lightning%7CPerson%7CUnknown')
  const history = page.getByRole('region', { name: 'Forest history' })
  await expect(history).toContainText('No matching records')
  await expect(history.getByRole('slider', { name: 'History year' })).toHaveAttribute('aria-valuenow', '2023')
  await expect(graphs(history)).toHaveCount(0)
  await page.getByRole('button', { name: /^Person\b/ }).click()
  await openFigure(graphs(history))
  await expect(button(page, 'Edit report figure')).toBeVisible()
})

test('historical sizes preserve existing outlines and cross-link separately reported areas', async ({ page }) => {
  let recover = false
  await page.route(/\/small-incidents(?:-[-\w]+)?\.json$/, (route) => {
    if (recover || route.request().resourceType() !== 'fetch') return route.continue()
    return route.fulfill({ status: 503 })
  })
  await open(page, 'forests&mode=fires&year=2023&feature=G90288')
  await expect(page.getByText(/^252 fires/)).toBeVisible()
  await button(page, '≥10 ha').click()
  await expect(page.getByText(/Smaller records unavailable/)).toBeVisible()
  await expect(page.getByText(/^252 fires/)).toBeVisible()
  recover = true
  await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText(/^409 fires/)).toBeVisible()
  await expect(page).toHaveURL(/minHa=10/)
  await page.waitForFunction(() => !!window.resourceMap.getSource('fill-shared-resource-fire-small'))
  await button(page, '>10 ha').click()
  await expect(page.getByText(/^401 fires/)).toBeVisible()
  await button(page, 'Perimeter · 768,915 ha').click()
  await expect(page.getByText(/^398 perimeters/)).toBeVisible()
  await expect(page).toHaveURL(/fire=perimeters/)
  await button(page, '≥10 ha').click()
  await expect(page.getByText(/^402 perimeters/)).toBeVisible()
  await button(page, 'Incident · 290,073.3 ha').click()
  await expect(page).toHaveURL(/feature=G90288/)
  await button(page, '≥100 ha').click()
  await expect(page.getByText(/^252 fires/)).toBeVisible()
  await expect(page).not.toHaveURL(/minHa=/)
  expect(await page.evaluate(() => !!window.resourceMap.getSource('fill-shared-resource-fire-perimeters'))).toBe(true)
})

test('province rings locate small perimeters and yield to the outline when selected', async ({ page }) => {
  await open(page, 'forests&mode=fires&fire=perimeters&minHa=10&year=2023')
  const source = 'circle-shared-resource-fire-locators'
  await expect(page.getByText(/Rings locate 2023 perimeters/)).toBeVisible()
  await page.waitForFunction((id) => {
    const map = window.resourceMap
    return map.getSource(id) && map.isSourceLoaded(id) && !map.isMoving()
  }, source)
  const overviewZoom = await page.evaluate(() => window.resourceMap.getZoom())
  const layer = await page.evaluate(
    (id) => window.resourceMap.getStyle().layers.find((layer) => layer.type === 'circle' && layer.source === id)?.id,
    source,
  )
  if (!layer) throw Error('Missing perimeter locator layer')
  const visible = () =>
    page.evaluate(
      (id) => window.resourceMap.queryRenderedFeatures(undefined, { layers: [id] }).map((f) => f.properties),
      layer,
    )
  await expect.poll(async () => (await visible()).length).toBeGreaterThan(0)
  await button(page, '2017').click()
  await page.getByRole('button', { name: /^Lightning\b/ }).click()
  await expect
    .poll(async () => {
      const hits = await visible()
      return hits.length > 0 && hits.every((p) => p.year === 2017 && p.cause !== 'Lightning')
    })
    .toBe(true)
  await button(page, 'Show all').click()
  await button(page, '2023').click()
  await button(page, '>10 ha').click()
  await expect
    .poll(async () => {
      const hits = await visible()
      return hits.length > 0 && hits.every((p) => p.year === 2023 && p.area > 10 && p.area < 100)
    })
    .toBe(true)
  const target = await page.evaluate((id) => {
    const map = window.resourceMap
    const { clientWidth, clientHeight } = map.getCanvas()
    for (const feature of map.queryRenderedFeatures(undefined, { layers: [id] })) {
      if (feature.geometry.type !== 'Point') continue
      const [lng, lat] = feature.geometry.coordinates
      const p = map.project([lng, lat])
      if (p.x < 60 || p.x > clientWidth - 70 || p.y < 125 || p.y > clientHeight - 60) continue
      if (map.queryRenderedFeatures(p, { layers: [id] }).length === 1)
        return { id: feature.properties.id, x: p.x, y: p.y }
    }
    throw Error('No isolated locator on the visible map')
  }, layer)
  await page.locator('canvas.maplibregl-canvas').click({ position: { x: target.x, y: target.y } })
  await expect(page).toHaveURL(new RegExp('feature=' + target.id + '\\b'))
  await expect(page.getByRole('region', { name: 'Selected record' })).toContainText('Ring marks location only')
  await page.waitForFunction(() => !window.resourceMap.isMoving() && window.resourceMap.getZoom() >= 8)
  await expect.poll(visible).toEqual([])
  await expect
    .poll(() =>
      page.evaluate(
        (id) =>
          window.resourceMap
            .queryRenderedFeatures()
            .some((f) => f.source === 'fill-shared-resource-fire-small' && f.properties.id === id),
        target.id,
      ),
    )
    .toBe(true)
  await button(page, '≥100 ha').click()
  await expect(page).not.toHaveURL(/feature=/)
  await expect.poll(() => page.evaluate((id) => !!window.resourceMap.getSource(id), source)).toBe(false)
  await expect.poll(() => page.evaluate(() => window.resourceMap.getZoom())).toBeCloseTo(overviewZoom, 2)
  await page.waitForFunction(() =>
    window.resourceMap
      .queryRenderedFeatures()
      .some((f) => f.source === 'fill-shared-resource-fire-perimeters' && f.properties.year === 2023),
  )
})

test('a playing forest timeline cannot write into an incoming line view', async ({ page }) => {
  await open(page, 'forests&year=1950')
  await page.clock.install()
  let release!: () => void
  const loaded = new Promise<void>((resolve) => {
    release = resolve
  })
  // Hold only the JS for the next lazy page. The history push is immediate,
  // while the previous React tree can still fire a 700 ms playhead timer.
  let requested = false
  await page.route(/\/LineViews(?:-[\w-]+)?\.(?:tsx|js)(?:\?.*)?$/, async (route) => {
    requested = true
    await loaded
    await route.continue()
  })
  try {
    await button(page, 'Play years').click()
    await expect(button(page, 'Pause years')).toBeVisible()
    await page.getByRole('combobox', { name: 'Corridor view' }).click()
    await page.getByRole('option', { name: 'Prince George', exact: true }).click()
    await expect.poll(() => requested).toBe(true)
    await page.clock.fastForward(1200)
    await expect(page).toHaveURL('/dev/corridor?view=prince-george')
  } finally {
    release()
  }
  await expect(page.getByRole('combobox', { name: 'Corridor view' })).toBeVisible({ timeout: 75000 })
  await expect(page).toHaveURL('/dev/corridor?view=prince-george')
})

test('Back and Forward cancel playback and tours without advancing the restored record', async ({ page }) => {
  await open(page, 'forests&year=1950')
  await button(page, 'Wildfire').click()
  await button(page, '1958').click()
  await button(page, 'Play years').click()
  await expect(button(page, 'Pause years')).toBeVisible()
  await page.goBack()
  await expect(button(page, 'Harvest')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Play years')).toBeVisible()
  await expect(page.getByRole('slider', { name: 'History year' })).toHaveAttribute('aria-valuenow', '1950')
  await button(page, 'Energy').click()
  await button(page, 'Tour').click()
  await expect(button(page, 'Resume tour')).toBeVisible()
  await page.goBack()
  await expect(button(page, 'Harvest')).toHaveAttribute('aria-pressed', 'true')
  await page.goForward()
  await expect(button(page, 'Plants')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Tour')).toBeVisible()
  await expect(button(page, 'Resume tour')).toHaveCount(0)
})

test('the mapsheet year, fire register and plant screen stay on one map', async ({ page }) => {
  await open(page, 'forests')
  await page.waitForFunction(
    () =>
      window.resourceMap.getLayer('resource-mapsheets') &&
      window.resourceMap.queryRenderedFeatures(undefined, { layers: ['resource-mapsheets'] }).length > 2000,
  )
  await button(page, '1950').click()
  await expect(page.getByText(/58 mapsheets/)).toBeVisible()
  await expect(button(page, 'Peak gross · 1988')).toBeVisible()
  await expect(button(page, 'Top sheet · 092B081')).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(
        () => window.resourceMap.queryRenderedFeatures(undefined, { layers: ['resource-mapsheets'] }).length,
      ),
    )
    .toBeLessThanOrEqual(58)
  await button(page, 'Next year').click()
  await expect(page).toHaveURL(/year=1951/)
  await button(page, 'Wildfire').click()
  const history = page.getByRole('slider', { name: 'History year' })
  await expect(history).toHaveAttribute('aria-valuenow', '1951')
  await expect(page.getByText(/^111 fires/)).toBeVisible()
  await button(page, '2017').click()
  await expect(page.getByText(/^90 fires/)).toBeVisible()
  // A byte-range TIFF covers the Prince George test view. Values of 19 mean loss in 2019.
  const bytes = Buffer.from(
    writeArrayBuffer(new Uint8Array(128 * 128).fill(19), {
      width: 128,
      height: 128,
      ModelPixelScale: [0.01, 0.01, 0],
      ModelTiepoint: [0, 0, 0, -123.4, 54.6, 0],
      GeographicTypeGeoKey: 4326,
      GTModelTypeGeoKey: 2,
      GTRasterTypeGeoKey: 1,
    }) as ArrayBuffer,
  )
  let reads = 0
  await page.route('https://storage.googleapis.com/earthenginepartners-hansen/**', async (route) => {
    const match = /bytes=(\d+)-(\d+)/.exec(route.request().headers().range)
    const start = match ? Number(match[1]) : 0
    const end = Math.min(match ? Number(match[2]) : bytes.length - 1, bytes.length - 1)
    reads++
    await route.fulfill({
      status: 206,
      contentType: 'image/tiff',
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Range',
        'Content-Range': 'bytes ' + start + '-' + end + '/' + bytes.length,
      },
      body: bytes.subarray(start, end + 1),
    })
  })
  await button(page, 'Satellite').click()
  await expect(history).toHaveAttribute('aria-valuenow', '2017')
  await expect(page).toHaveURL(/scale=bc/)
  await expect(page.getByText('BC loss through 2017')).toBeVisible()
  await button(page, 'Harvest').click()
  await expect(page).toHaveURL(/mode=harvest/)
  await expect(history).toHaveAttribute('aria-valuenow', '2017')
  await page.goBack()
  await expect(page).toHaveURL(/scale=bc/)
  await expect(history).toHaveAttribute('aria-valuenow', '2017')
  expect(reads).toBe(0)
  await button(page, 'Prince George').click()
  await expect(page.getByText(/No loss recorded through 2017/)).toBeVisible({ timeout: 45_000 })
  await button(page, '2020').click()
  await expect(page.getByText('Loss in 2019')).toBeVisible({ timeout: 45_000 })
  const before = reads
  expect(before).toBeGreaterThan(0)
  await button(page, '2010').click()
  await expect(page.getByText(/No loss recorded through 2010/)).toBeVisible()
  await button(page, '2020').click()
  await expect(page.getByText('Loss in 2019')).toBeVisible()
  expect(reads).toBe(before)
  await button(page, 'Energy').click()
  await expect(page.getByText(/^170 plants/)).toBeVisible()
  await expect(button(page, 'Peace River')).toHaveAttribute('title', /G\.M\. Shrum/)
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.resourceMap.getCanvas().isConnected &&
          !!window.resourceMap.getSource('line-shared-resource-transmission'),
      ),
    )
    .toBe(true)
  await button(page, 'Tour').click()
  await expect(button(page, 'Resume tour')).toBeVisible()
  await expect(page).toHaveURL(/feature=g-m-shrum/)
  await button(page, 'Next stop').click()
  await expect(page).toHaveURL(/feature=mica/)
  await page.keyboard.press('Escape')
  await expect(button(page, 'Tour')).toBeVisible()
  await button(page, 'Wind').click()
  await expect(page.getByText(/^300 turbines/)).toBeVisible()
  await button(page, 'Dams').click()
  await expect(page.getByText(/^97 dams/)).toBeVisible()
  await button(page, 'Solar').click()
  await expect(page.getByText('156 of 365 points meet both limits.')).toBeVisible()
  await page.getByRole('slider', { name: 'Minimum solar yield' }).press('End')
  await button(page, 'Only show matches').click()
  await expect(page.getByText('0 matching communities')).toBeVisible()
  await expect(page.getByText(/No matching records/)).toBeVisible()
})

test('solar statistics need a register and survive a failed grid and hidden markers', async ({ page }) => {
  let recover = false
  // The development server also serves URL imports for these assets.
  await page.route(/\/(?:solar|grid)(?:-[-\w]+)?\.json$/, (route) => {
    const r = route.request()
    if (r.resourceType() !== 'fetch' || (recover && r.url().includes('/solar'))) return route.continue()
    return route.fulfill({ status: 503 })
  })
  await open(page, 'energy&mode=solar')
  await expect(page.getByText('Records unavailable')).toBeVisible()
  await expect(page.getByText(/points meet both limits/)).toHaveCount(0)
  await expect(page.getByText(/No matching records/)).toHaveCount(0)
  recover = true
  await page.getByRole('alert').getByRole('button', { name: 'Retry' }).click()
  const stats = page.getByText('156 of 365 points meet both limits.')
  await expect(stats).toBeVisible()
  await expect(page.getByText('156 matching communities')).toBeVisible()
  await expect(page.getByText(/Some data could not load/)).toBeVisible()
  await page.getByTestId('resource-scene').getByRole('button', { name: 'Layers' }).click()
  await button(page, 'Hide Solar').click()
  await button(page, 'Close Layers').click()
  await expect(page.getByText('Resource layer hidden')).toBeVisible()
  await expect(stats).toBeVisible()
  await button(page, 'Show Solar').click()
  await expect(page.getByText('156 matching communities')).toBeVisible()
})

test('a phone deep link opens the municipal point and sources remain accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page, 'energy&mode=solar&feature=prince-george')
  await expect(page.getByRole('heading', { name: 'Prince George' })).toBeVisible()
  await expect(page.getByText('1,582 m')).toBeVisible()
  await expect(page.getByText(/Monthly yield/)).toBeVisible()
  expect(await page.getByTestId('resource-explorer').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true)
  await button(page, 'Sources and help').click()
  await expect(page.getByRole('dialog').getByText('How to read this map')).toBeVisible()
  await page.keyboard.press('Escape')
  await button(page, 'Clear selection').click()
  await expect(page).not.toHaveURL(/feature=/)
  await page.getByTestId('resource-scene').getByRole('button', { name: 'Layers' }).click()
  await page
    .getByTestId('resource-layers')
    .getByRole('button', { name: /Transmission lines/i })
    .first()
    .click()
  await button(page, "What's here?").click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(button(page, 'Stop reading the map')).toBeVisible()
  await expect(page.getByText('Choose a point to read reference layers')).toBeInViewport()
  await button(page, 'Stop reading the map').click()
  await expect(page.getByTestId('resource-layers')).toBeVisible()
})

test('the terrain profile removes 3D exaggeration and follows the sketch', async ({ page }) => {
  await page.setViewportSize({ width: 850, height: 540 })
  await open(page, 'mining&feature=mount-milligan')
  await page.waitForFunction(() => !window.resourceMap.isMoving() && window.resourceMap.getZoom() >= 11.9)
  await button(page, 'Measure').click()
  const canvas = page.locator('canvas.maplibregl-canvas')
  await canvas.click({ position: { x: 210, y: 210 } })
  await canvas.click({ position: { x: 295, y: 225 } })
  await button(page, 'Finish line').click()
  await button(page, '3D terrain').click()
  // Terrarium 128, 128, 128 means 128.5 m before the 1.5× terrain multiplier.
  await expect(page.getByText('Start 128.5 m · End 128.5 m')).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/Climb 0 m · Descent 0 m/)).toBeVisible()
})

test('Existing grid keeps plants, dams and wind units separate on one map', async ({ page }) => {
  await open(page, 'energy')
  const total = page.getByText(/^170 plants · 18,987\.6 MW$/)
  await expect(total).toBeVisible()
  await button(page, 'Existing grid').click()
  await expect(page).toHaveURL(/network=1/)
  await expect(page.getByText(/^300 turbines · 2025.*97 dams · 2026/)).toBeVisible()
  await expect(total).toBeVisible()
  await button(page, 'Columbia River').click()
  await expect(page).toHaveURL(/feature=mica/)
  await page.waitForFunction(() => {
    const map = window.resourceMap
    return (
      !map.isMoving() &&
      map.getZoom() > 11.5 &&
      map.queryRenderedFeatures(map.project([-118.56587, 52.07774])).some((f) => f.properties?.name === 'Mica Dam')
    )
  })
  const dam = await page.evaluate(() => {
    const point = window.resourceMap.project([-118.56587, 52.07774])
    return { x: point.x, y: point.y }
  })
  await page.locator('canvas.maplibregl-canvas').click({ position: dam })
  await expect(page.getByRole('heading', { name: 'Mica Dam' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Selected record' })).toContainText('243 m high')
  await expect(page).toHaveURL(/feature=351/)
  await button(page, 'Large dams').click()
  await expect(page).not.toHaveURL(/feature=/)
  await expect(page).toHaveURL(/network=turbines/)
  await expect(button(page, 'Wind turbines')).toHaveAttribute('aria-pressed', 'true')
  await expect(button(page, 'Large dams')).toHaveAttribute('aria-pressed', 'false')
  await page.getByRole('textbox', { name: 'Find a record' }).fill('SKK1')
  await page.getByRole('button', { name: /^Sukunka Wind Energy Project · SKK1\b/ }).click()
  await expect(page.getByRole('figure', { name: 'Turbine model · SKK1' })).toBeVisible()
  await button(page, 'Next record').click()
  await expect(page).toHaveURL(/feature=SKK2\b/)
  await expect(page.getByRole('figure', { name: 'Turbine model · SKK2' })).toBeVisible()
  await expect(total).toBeVisible()
  await button(page, 'Open in Wind · 2025').click()
  await expect(page).toHaveURL(/mode=turbines/)
  await expect(page).toHaveURL(/feature=SKK2\b/)
  await expect(page).not.toHaveURL(/network=/)
})
