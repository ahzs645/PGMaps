import { expect, test, type Page } from '@playwright/test'
import { skiMapPath } from '../../src/pages/dev-ski-hills/fieldMap'
import { skiMaps } from '../../src/pages/dev-ski-hills/skiDestinations'
import { WINTER, WINTER_NIGHT } from '../../src/pages/dev-ski-hills/winterStyle'
import { choose } from './styled-select'

/** Leave the PGMaps hill, trail data, terrain and WebGL layers real. Keep the providers deterministic. */
async function weather(page: Page) {
  await page.route(/^https:/, async (route) => {
    const { hostname, searchParams: params } = new URL(route.request().url())
    if (hostname === 'basemaps.cartocdn.com')
      return route.fulfill({
        json: {
          version: 8,
          sources: {},
          glyphs: 'https://example.invalid/{fontstack}/{range}.pbf',
          layers: [{ id: 'background', type: 'background' }],
        },
      })
    if (hostname === 'api.weather.gc.ca')
      return route.fulfill({
        json: {
          features: [
            {
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [-124, 50],
                    [-117, 50],
                    [-117, 55],
                    [-124, 55],
                    [-124, 50],
                  ],
                ],
              },
              properties: {
                alert_type: 'warning',
                alert_name_en: 'Snowfall warning',
                feature_name_en: 'Test region',
                alert_text_en: 'Test details',
              },
            },
          ],
        },
      })
    if (!['api.open-meteo.com', 'historical-forecast-api.open-meteo.com'].includes(hostname)) return route.abort()
    const latitude = params.get('latitude')!.split(',').map(Number)
    const longitude = params.get('longitude')!.split(',').map(Number)
    const rows = latitude.map((lat, i) => {
      const where = { latitude: lat, longitude: longitude[i], elevation: 1200 }
      if (params.get('daily')) {
        const start = Date.parse(params.get('start_date')!)
        const end = Date.parse(params.get('end_date')!)
        const time = Array.from({ length: 1 + (end - start) / 86400000 }, (_, n) =>
          new Date(start + n * 86400000).toISOString().slice(0, 10),
        )
        return { ...where, daily_units: { snowfall_sum: 'cm' }, daily: { time, snowfall_sum: time.map(() => i + 1) } }
      }
      const time = Array.from({ length: 39 * 24 }, (_, n) => (Math.floor(Date.now() / 3600000) - 31 * 24 + n) * 3600)
      return {
        ...where,
        timezone: 'America/Vancouver',
        utc_offset_seconds: -25200,
        hourly_units: {
          temperature_2m: '°C',
          snowfall: 'cm',
          snow_depth: 'm',
          wind_speed_10m: 'km/h',
          wind_gusts_10m: 'km/h',
          wind_direction_10m: '°',
        },
        hourly: {
          time,
          temperature_2m: time.map(() => -3),
          snowfall: time.map(() => 0.5),
          snow_depth: time.map(() => 0.42),
          wind_speed_10m: time.map(() => 16),
          wind_gusts_10m: time.map(() => 28),
          wind_direction_10m: time.map(() => 270),
        },
      }
    })
    return route.fulfill({ json: rows.length === 1 ? rows[0] : rows })
  })
}

/** Inspect the live map so a label alone cannot pass the test. */
async function paint(page: Page, centre?: readonly [number, number] | 'trails') {
  return page.evaluate(async (point) => {
    const el = document.querySelector('.maplibregl-map')
    const key = el && Object.keys(el).find((k) => k.startsWith('__reactFiber$'))
    if (!el || !key) return
    type Map = import('maplibre-gl').Map
    type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    let fiber = (el as unknown as Record<string, Fiber>)[key]
    for (let d = 0; fiber && d < 200; d++, fiber = fiber.return!) {
      for (let h = fiber.memoizedState, n = 0; h && n < 40; h = h.next, n++) {
        const v = h.memoizedState
        const map = v && typeof v === 'object' && 'current' in v ? v.current : (v as Map | undefined)
        if (typeof map?.getLayer !== 'function') continue
        if (point === 'trails') {
          if (!map.getLayer('ski-run')) continue
          const lines = await map.getSource<import('maplibre-gl').GeoJSONSource>('ski-runs')?.getData()
          const overlay = await map.getSource<import('maplibre-gl').GeoJSONSource>('ski-route')?.getData()
          if (lines?.type !== 'FeatureCollection') continue
          return {
            colour: map.getPaintProperty('ski-run', 'line-color'),
            sectionCount: lines.features.length,
            larchIds: [
              ...new Set(
                lines.features.filter((f) => f.properties?.label === 'Larch Loop').map((f) => f.properties?.id),
              ),
            ],
            closed: lines.features.filter((f) => f.properties?.closed).length,
            route: overlay?.type,
          }
        }
        if (!map.getLayer('ski-conditions')) continue
        const ids = map.getStyle().layers.map((l) => l.id)
        if (point) {
          const { x, y } = map.project([point[0], point[1]])
          const top = document.querySelector('[data-testid="ski-conditions"]')!.getBoundingClientRect().top
          return { visible: x > 0 && x < el.clientWidth && y > 0 && y + el.getBoundingClientRect().top < top }
        }
        return {
          belowRuns: ids.indexOf('ski-conditions') < ids.indexOf('ski-slow'),
          shown: map.getLayoutProperty('ski-conditions', 'visibility') !== 'none',
          ground: map.getPaintProperty('background', 'background-color'),
        }
      }
    }
  }, centre)
}

test('Otway consolidates the sections, changes colour, and keeps a shared route off the base layer', async ({
  page,
}) => {
  test.setTimeout(150000)
  await weather(page)
  // The test must work without a private demo file, including with the local endpoint unavailable.
  await page.route('**/__dev_otway', (r) => r.fulfill({ status: 404 }))
  await page.goto('/dev/ski-hills/?hill=otway&view=2d', { waitUntil: 'domcontentloaded' })
  const sidebar = page.getByLabel('Nordic trail report')
  const input = page.getByPlaceholder('Find a Nordic trail')
  const detail = page.getByTestId('nordic-trail').filter({ visible: true })
  const back = page.getByRole('button', { name: 'Back to the list' })
  const trails = () => expect.poll(() => paint(page, 'trails'), { timeout: 30000 })
  await expect(sidebar).toBeVisible({ timeout: 60000 })
  await trails().toMatchObject({ sectionCount: 187, closed: 0 })
  await input.fill('Larch Loop')
  await expect(page.getByText('Larch Loop', { exact: true })).toHaveCount(1)
  await sidebar.getByRole('button', { name: 'Larch Loop demo' }).click()
  await expect(detail).toContainText('Dec 29, 11:01 AM')
  await expect(detail).toContainText('Dec 17, 11:44 AM')
  for (const label of ['70%', '24%', '92%', '1.91 km', 'Lit for night skiing', 'Skate and classic'])
    await expect(detail.getByText(label, { exact: true })).toBeVisible()
  await expect(detail.getByLabel('Trail profile by distance')).toBeVisible()
  await trails().toMatchObject({ colour: ['get', 'status'], larchIds: ['nordic-larch-example'], sectionCount: 187 })
  await back.click()
  await expect(back).toHaveCount(0)
  await sidebar.getByRole('button', { name: /Grooming by distance/ }).click()
  const file = sidebar.getByLabel('Open saved Nordic Pulse report')
  const open = (html: string) =>
    file.setInputFiles({ name: 'snapshot.html', mimeType: 'text/html', buffer: Buffer.from(html) })
  await open('<html></html>')
  await expect(sidebar).toContainText('no Nordic Pulse report')
  await trails().toMatchObject({ larchIds: ['nordic-larch-example'] })

  const clubId = 'BC-CaledoniaNordic'
  const u = 'https://api.nordic-pulse.com/v3/ski-areas/' + clubId
  const trail = {
    _id: 'ridge',
    type: 'trail',
    name: 'Example Ridge',
    distance: 130,
    open: false,
    elevation: {
      asc: 5,
      dsc: 0,
      low: 610,
      high: 615,
      ways: [
        {
          id: 9,
          ele: [
            [-122.88, 53.96, 610],
            [-122.878, 53.96, 615],
          ],
        },
      ],
    },
    waypointsLastGroomedRendered: [{ id: 9, '14d': 'today' }],
  }
  const state = {
    area: { u, b: { clubId, timezone: 'America/Vancouver', updatedAt: '2026-12-29T19:00:00Z', distance: 130 } },
    data: {
      u: u + '/data-npw',
      b: { trails: [trail, { ...trail, type: 'route', _id: 'circuit', name: 'Example Circuit' }] },
    },
  }
  await open('<script type="application/json" id="ng-state">' + JSON.stringify(state) + '</script>')
  await expect(sidebar).toContainText('1 closed')
  await sidebar.getByRole('button', { name: 'Trackset', exact: true }).click()
  await trails().toMatchObject({ colour: ['get', 'trackset'], closed: 1 })
  await sidebar.getByRole('button', { name: 'Status', exact: true }).click()
  await trails().toMatchObject({ colour: ['get', 'status'], closed: 1 })
  await input.fill('Example Circuit')
  await page.getByRole('button', { name: /Example Circuit.*Route/ }).click()
  await trails().toMatchObject({ route: 'MultiLineString', closed: 1 })
  await back.click()
  await expect(back).toHaveCount(0)
  await trails().toMatchObject({ route: 'FeatureCollection', closed: 1 })
  await sidebar.getByRole('button', { name: 'Clear report' }).click()
  await trails().toMatchObject({ sectionCount: 187, closed: 0 })
  await page.getByRole('group', { name: 'Season' }).getByRole('button', { name: 'Summer' }).click()
  await expect(sidebar).toHaveCount(0)
})

test('Otway in Field opens a dated trail card with a usable elevation graph on a small screen', async ({ page }) => {
  test.setTimeout(90000)
  await weather(page)
  await page.route('**/__dev_otway', (r) => r.fulfill({ body: 'null', contentType: 'application/json' }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.addInitScript(() => Object.assign(window, { ReactNativeWebView: { postMessage: () => undefined } }))
  await page.goto('/dev/ski-hills/?hill=otway&field=1&view=2d&item=nordic-larch-example', {
    waitUntil: 'domcontentloaded',
  })
  const card = page.getByTestId('nordic-trail').filter({ visible: true })
  await expect(card).toContainText('Example · Dec 29, 2026', { timeout: 60000 })
  await page.getByRole('separator', { name: 'Resize selected feature card' }).press('ArrowUp')
  const profile = card.getByLabel('Trail profile by distance')
  await profile.scrollIntoViewIfNeeded()
  await expect(profile).toBeInViewport()
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await expect
    .poll(() => paint(page, 'trails'), { timeout: 30000 })
    .toMatchObject({ larchIds: ['nordic-larch-example'] })
})

for (const { id } of Object.values(skiMaps)) {
  test(id + ' shows five condition layers, the reports and 7 days of hours in both themes', async ({ page }) => {
    test.setTimeout(150000)
    const phone = id !== 'revelstoke'
    if (phone) await page.setViewportSize(id === 'troll' ? { width: 375, height: 667 } : { width: 390, height: 844 })
    if (id === 'hart' || id === 'otway')
      await page.addInitScript(() => Object.assign(window, { ReactNativeWebView: { postMessage: () => undefined } }))
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await weather(page)
    await page.goto(skiMapPath({ hill: id }, 'conditions') + '&view=2d', { waitUntil: 'domcontentloaded' })
    const panel = page.getByTestId('ski-conditions')
    const press = (name: string) => panel.getByRole('button', { name, exact: true }).click()
    await expect(panel).toContainText('Snowfall warning', { timeout: 60000 })
    await expect(panel).toContainText('0.5 cm')
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      const ground = (colorScheme === 'dark' ? WINTER_NIGHT : WINTER).snow
      await expect.poll(() => paint(page), { timeout: 30000 }).toEqual({ ground, shown: true, belowRuns: true })
      if (phone)
        await expect.poll(() => paint(page, skiMaps[id].forecastPoint), { timeout: 15000 }).toEqual({ visible: true })
      await expect(page.locator('html')).toHaveClass(new RegExp(colorScheme))
      await press('Sun')
      await press('Day')
      await expect(panel).toContainText('5+ h')
      await press('Wind')
      await expect(panel).toContainText('Gusts 28 km/h')
      await press('Powder')
      await expect(panel).toContainText('24 h snow 12 cm')
      await press('Snow')
      const period = panel.getByRole('combobox', { name: 'Snow period' })
      await choose(period, '168')
      await expect(panel).toContainText('84 cm')
      await choose(period, 'next72')
      await expect(panel).toContainText('36 cm')
      await press('Surface')
      await expect(panel).toContainText('Softening')
      await expect.poll(() => paint(page)).toEqual({ ground, shown: true, belowRuns: true })
      await press('Hourly')
      const days = panel.getByRole('group', { name: 'Seven-day forecast' }).locator('button[aria-pressed]')
      expect(await days.count()).toBeGreaterThanOrEqual(7)
      await days.last().click()
      await expect(panel).toContainText('Depth 42 cm')
      await press('Now')
      await press('Report')
      await expect(panel).toContainText('30-day trend')
      if (!phone) {
        // The sidebar's collapse handle protrudes 32 px over the left edge of the map.
        const inset = await panel.evaluate(
          (el) =>
            el.getBoundingClientRect().left - document.querySelector('.maplibregl-map')!.getBoundingClientRect().left,
        )
        expect(inset).toBeGreaterThan(32)
      }
      await expect(panel).toContainText(
        {
          hart: 'Check operating hours',
          troll: 'Marginal',
          revelstoke: 'Storm snow',
          otway: 'Nordic Pulse grooming report',
        }[id],
      )
      await press('Compare')
      await press('72 h')
      await expect(panel.getByText('36 cm', { exact: true })).toHaveCount(Object.keys(skiMaps).length)
      await press('Season')
      await panel.getByRole('group', { name: 'Winter', exact: true }).getByRole('button').last().click()
      await expect(panel.getByText('Troll Resort')).toBeVisible()
      await expect(panel.getByText(skiMaps.otway.name)).toBeVisible()
      await press('Map')
      expect(await panel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
    }
    if (id === 'hart') {
      await press('Compare')
      await panel.getByText(skiMaps.otway.name).click()
      await expect(page).toHaveURL(/hill=otway/)
      await press('Report')
      await expect(panel).toContainText('Nordic Pulse grooming report')
    }
    await press('Close conditions')
    await expect(panel).toHaveCount(0)
    if (id === 'otway') {
      await page.getByTestId('ski-trail-toggle').click()
      await expect(page.getByTestId('ski-trail-map')).toHaveAttribute('data-picture', 'hill', { timeout: 30000 })
    }
    if (!phone) {
      // The illustrated trail map uses a different projection from the weather raster.
      const trail = page.getByTestId('ski-trail-toggle')
      await trail.click()
      await expect(page.getByTestId('ski-trail-map')).toHaveAttribute('data-picture', 'hill', { timeout: 30000 })
      await page.getByRole('button', { name: 'Snow & weather' }).click()
      await expect(panel).toBeVisible()
      await expect(page).not.toHaveURL(/show=trail/)
      await expect.poll(() => paint(page), { timeout: 30000 }).toMatchObject({ shown: true, belowRuns: true })
      await trail.click()
      await expect(panel).toHaveCount(0)
      await expect(page).not.toHaveURL(/conditions=1/)
      await expect(page.getByTestId('ski-trail-map')).toBeVisible()
    }
    expect(errors).toEqual([])
  })
}

test('unavailable providers leave the sun map usable and never announce an all-clear', async ({ page }) => {
  test.setTimeout(90000)
  await weather(page)
  const providers = /^https:\/\/api\.(weather\.gc\.ca|open-meteo\.com)\//
  await page.route(providers, (route) => route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto('/dev/ski-hills?hill=troll&conditions=1&view=2d', { waitUntil: 'domcontentloaded' })
  const panel = page.getByTestId('ski-conditions')
  await expect(panel).toContainText('Terrain shadows', { timeout: 45000 })
  await expect(panel).toContainText('Alerts unavailable')
  await expect(page.getByText('No alerts at hill centre')).toHaveCount(0)
  await expect(panel).toContainText('Weather unavailable')
  await page.unroute(providers)
  await panel.getByText('Alerts unavailable', { exact: false }).click()
  await expect(panel).toContainText('Snowfall warning')
  await panel.getByText('Weather unavailable', { exact: false }).click()
  await expect(panel).toContainText('0.5 cm')
})
