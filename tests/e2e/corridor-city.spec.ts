import { test, expect, type Page } from '@playwright/test'

const open = '/dev/corridor?view=city'
const ready = '.city-stage > canvas[data-ready="true"]'
const render = (page: Page) => expect(page.locator(ready)).toBeVisible({ timeout: 75000 })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const feed = (page: Page, name: string) => page.locator('[data-city-feed="' + name + '"]')

/** The parcel years as data. The dev server keeps `?no-inline` on the address, and asks for its module with `?import`. */
const parcelYears = /\/parcel-years(?:-[-\w]+)?\.json(?:\?no-inline)?$/i

/** Exercise the mounted atom registry without depending on any public service or a station value. */
async function fixtures(page: Page, failAir = false) {
  await page.clock.setFixedTime(new Date('2026-12-29T18:30:00Z'))
  const at = { LATITUDE: '53.914', LONGITUDE: '-122.745', DATE_PST: '2026-12-29 10:00' }
  const calls = { air: 0, temperature: 0, fire: 0, quakes: 0, permits: 0 }
  await page.route('https://csv-parser.api.gov.bc.ca/**', (route) => {
    if (route.request().url().includes('AQHIWebMap')) {
      if (++calls.air === 1 && failAir) return route.fulfill({ status: 503 })
      return route.fulfill({ json: [{ ...at, AQHI_AREA: 'Prince George', URL: '', VALUE: '3', FIRST_FORECAST: '1' }] })
    }
    calls.temperature++
    return route.fulfill({
      json: [
        {
          ...at,
          CITY: 'Prince George',
          STATION_NAME: 'Test station',
          EMS_ID: '1',
          STATUS: 'ON',
          TEMP: '2',
          TEMP_UNIT: 'Deg.C',
          WSPD_SCLR: '1',
          WSPD_UNIT: 'm/s',
        },
      ],
    })
  })
  await page.route('https://services2.arcgis.com/**/Building_Permit_Applications/**', (route) => {
    calls.permits++
    const query = new URL(route.request().url()).searchParams
    const located = query.get('outFields')?.includes('StreetName')
    if (located) expect(query.get('objectIds')).toBe('1')
    return route.fulfill({
      json: {
        features: [
          {
            attributes: {
              ESRI_OID: 1,
              FolderNumber: 'A1',
              DateIssued: 'Dec 28 2026 12:00AM',
              Value: 500,
              ...(located ? { Address: 1100, StreetName: 'PATRICIA BOULEVARD', Type: 'Fixture permit' } : {}),
            },
          },
        ],
      },
    })
  })
  await page.route('https://services6.arcgis.com/**/BCWS_ActiveFires_PublicView/**', (route) => {
    calls.fire++
    return route.fulfill({ json: { features: [] } })
  })
  await page.route('https://earthquake.usgs.gov/**', (route) => {
    calls.quakes++
    return route.fulfill({ json: { features: [] } })
  })
  return calls
}

test.describe('Corridor · Prince George', () => {
  test.use({
    serviceWorkers: 'block',
    deviceScaleFactor: 0.6,
    contextOptions: { reducedMotion: 'reduce' },
    viewport: { width: 1240, height: 784 },
  })
  test.setTimeout(150000)

  test('desktop and mobile offer the same explorers without changing the active replay', async ({ page }) => {
    const calls = await fixtures(page)
    let citySheets = 0
    page.on('request', (r) => {
      if (/\/downtown(?:-[-\w]+)?\.json$/.test(r.url())) citySheets++
    })
    await page.goto('/dev/corridor?page=ask')
    const explore = button(page, 'Explore BC maps')
    await expect(explore).toBeVisible({ timeout: 60000 })
    await explore.press('Enter')
    const menu = page.getByRole('dialog', { name: 'Explore BC maps' })
    await expect(menu.getByRole('link', { name: /Live city/ })).toBeFocused()
    const paths = ['city', 'diagram', 'mining', 'forests', 'energy', 'screening', 'tabletop', 'prince-george'].map(
      (v) => '/dev/corridor?view=' + v,
    )
    const links = (selector: string) =>
      page
        .locator(selector)
        .getByRole('link')
        .evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')))
    expect(await links('[aria-label="Explore BC maps"][role="dialog"]')).toEqual(paths)
    await page.keyboard.press('Escape')
    await expect(explore).toBeFocused()
    await page.setViewportSize({ width: 390, height: 844 })
    const search = button(page, 'Search assets, conditions, pages and BC maps')
    await expect(search).toHaveAttribute('aria-keyshortcuts', 'Control+K Meta+K')
    await search.click()
    const query = page.getByRole('combobox', { name: 'Search the twin' })
    await query.fill('Explore BC maps')
    await expect(page.getByRole('option')).toHaveCount(paths.length)
    await query.fill('digital twin')
    await expect(page.getByRole('option', { name: /Live city/ })).toBeVisible()
    await query.fill('wind and solar')
    await expect(page.getByRole('option', { name: /Wind & solar/ })).toBeVisible()
    await query.press('Escape')
    await expect(search).toBeFocused()
    await button(page, 'More').click()
    const more = page.getByRole('dialog', { name: 'More pages' })
    await expect(more.getByRole('heading', { name: 'Explore BC maps' })).toBeVisible()
    expect(await links('.tw-more')).toEqual(expect.arrayContaining(paths))
    expect(citySheets).toBe(0)
    expect(calls.permits).toBe(0)
    await more.getByRole('link', { name: /Live city/ }).click()
    await render(page)
    await expect(page).toHaveURL(/\/dev\/corridor\?view=city$/)
    await expect(feed(page, 'air')).toContainText('AQHI 3')
    expect(citySheets).toBe(1)
    await page.goBack()
    await expect(page).toHaveURL(/page=ask/)
    await expect(button(page, 'More')).toBeVisible({ timeout: 60000 })
  })

  test('a selected building hands its position, lens and daylight preview to the diagram', async ({ page }) => {
    await fixtures(page)
    await page.goto(open + '&mode=surface&r=500&light=600')
    await render(page)
    await button(page, 'Find in Prince George').click()
    await page.getByRole('combobox').fill('1100 Patricia')
    await page.keyboard.press('Enter')
    await expect(page.getByRole('complementary', { name: 'Selected feature' })).toContainText('City Hall')
    await button(page, 'Prince George').click()
    const link = page.getByRole('dialog', { name: 'Explore the corridor' }).getByRole('link', { name: 'Site diagram' })
    await expect(link).toHaveAttribute('href', /view=diagram&centre=38\.1,351\.9&radius=500&day=2026-12-29&minute=600/)
    await link.click()
    await expect(page.locator('.sd-now')).toContainText('10:00', { timeout: 60000 })
    await expect(page.locator('.sd-heading')).toContainText('500 m')
    await expect(button(page, 'Export')).toBeEnabled({ timeout: 60000 })
    await button(page, 'Studio').click()
    await expect(page.getByRole('link', { name: 'Open this site in Live city' })).toHaveAttribute(
      'href',
      /view=city&mode=surface&camera=38\.1,351\.9,0,48,1000&r=500&light=600/,
    )
  })

  test('independent feeds, a daylight preview, visibility and a shareable inspection', async ({ page, context }) => {
    const calls = await fixtures(page, true)
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    await page.goto(open)
    await render(page)
    await expect(feed(page, 'weather')).toContainText('2 °C')
    await expect(feed(page, 'air')).toContainText('Unavailable')
    await expect(feed(page, 'permits')).toContainText('Last Dec 28')
    await expect(feed(page, 'fires')).toContainText('0')
    await expect(feed(page, 'quakes')).toContainText('0')
    await button(page, 'Retry air quality').click()
    await expect(feed(page, 'air')).toContainText('AQHI 3')
    const sun = page.getByRole('slider', { name: 'Time of day' })
    await sun.press('Home')
    await expect(sun).toHaveAttribute('aria-valuetext', '00:00')
    await expect(page.locator('.city-panel-title time')).toHaveText('11:30')
    await page.getByRole('group', { name: 'City view' }).getByRole('button', { name: 'Surface' }).click()
    await expect(page.locator('[data-base-layer="water"]')).toHaveCount(0)
    await button(page, 'Overview').click()
    await expect(page.locator('[data-base-layer="water"]')).toHaveCount(1)
    await button(page, 'Lens').click()
    await page.getByRole('slider', { name: 'Lens radius' }).press('ArrowRight')
    await button(page, 'Hide Storm drains').click()
    await expect(page.locator('[data-base-layer="water"]')).toContainText('254.2 km')
    await expect(page.locator('[data-base-layer="transmission"]')).toContainText('20.5 km')
    await button(page, 'Hide Water transmission').click()
    await button(page, 'Find in Prince George').click()
    await page.getByRole('combobox').fill('1100 Patricia')
    await page.keyboard.press('Enter')
    const record = page.getByRole('complementary', { name: 'Selected feature' })
    await expect(record).toContainText('City Hall')
    await expect(record).toContainText('21.5 m')
    await button(page, 'Share this view').click()
    const url = await page.evaluate(() => navigator.clipboard.readText())
    const q = new URL(url).searchParams
    expect(q.get('view')).toBe('city')
    expect(q.get('pick')).toMatch(/^b-\d+$/)
    expect(q.get('light')).toBe('0')
    expect(q.get('r')).toBe('500')
    expect(q.get('layers')?.split(',')).not.toContain('storm')
    expect(q.get('layers')?.split(',')).toContain('water')
    expect(q.get('layers')?.split(',')).not.toContain('transmission')
    expect(calls).toEqual({ temperature: 1, air: 2, fire: 1, permits: 1, quakes: 1 })
    await page.goto(url)
    await render(page)
    await expect(record).toContainText('City Hall')
    await expect(sun).toHaveAttribute('aria-valuetext', '00:00')
    await button(page, 'Live').click()
    await expect(sun).toHaveAttribute('aria-valuetext', '11:30')
    await button(page, 'Show Issued permits').click()
    await expect(page.locator('.city-permit-key')).toContainText('1 of 1 citywide')
    await button(page, 'Inspect an address').click()
    await expect(record).toContainText('Fixture permit')
    await button(page, 'Hide Issued permits').click()
    await expect(record).not.toContainText('Fixture permit')
  })

  test('a layer is picked out on hover, switched by its name and kept alone from its menu', async ({ page }) => {
    await fixtures(page)
    await page.goto(open + '&mode=surface')
    await render(page)
    const row = (key: string) => page.locator(`[data-base-layer="${key}"]`)
    const canvas = page.locator('.city canvas').first()
    // Clear of the panels, over the streets in the middle of the view.
    const picture = () => page.screenshot({ clip: { x: 420, y: 330, width: 260, height: 160 } })
    await expect(canvas).toBeVisible()
    await page.mouse.move(620, 40)
    const plain = await picture()
    await row('roads').hover()
    await expect.poll(async () => (await picture()).equals(plain)).toBe(false)
    await row('parks').getByText('Parks', { exact: true }).click()
    await expect(button(page, 'Show Parks')).toBeVisible()
    await row('buildings').click({ button: 'right' })
    const menu = page.getByRole('menu', { name: 'Options for Buildings' })
    await menu.getByRole('menuitem', { name: 'Show only this layer' }).click()
    await expect(menu).toHaveCount(0)
    await expect(button(page, 'Hide Buildings')).toBeVisible()
    for (const name of ['Streets & trails', 'Parks', 'Public trees', 'every layer in Places & travel'])
      await expect(button(page, 'Show ' + name)).toBeVisible()
    await row('buildings').click({ button: 'right' })
    await menu.getByRole('menuitem', { name: 'Show all layers' }).click()
    await expect(button(page, 'Hide Streets & trails')).toBeVisible()
    // Reading the permit feed stays a choice of its own.
    await expect(button(page, 'Show Issued permits')).toBeVisible()
  })

  test('service lines are read only when switched on, and can be asked for again after a failure', async ({ page }) => {
    await fixtures(page)
    let asked = 0
    let failing = true
    await page.route(/District_Energy\/MapServer\/2\/query/, (route) => {
      asked++
      if (failing) return route.fulfill({ status: 503 })
      if (route.request().url().includes('returnCountOnly')) return route.fulfill({ json: { count: 1 } })
      return route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { OBJECTID: 1 },
              geometry: {
                type: 'LineString',
                coordinates: [
                  [-122.75, 53.915],
                  [-122.74, 53.915],
                ],
              },
            },
          ],
        },
      })
    })
    await page.goto(open + '&mode=overview')
    await render(page)
    const row = page.locator('[data-base-layer="districtEnergy"]')
    await expect(button(page, 'Show District Energy')).toBeVisible()
    expect(asked).toBe(0)
    await row.getByText('District Energy', { exact: true }).click()
    await expect(row).toContainText('Unavailable')
    failing = false
    await button(page, 'Try again').click()
    await expect(row).toContainText('0.7 km')
    await row.getByText('District Energy', { exact: true }).click()
    await expect(row).not.toContainText('km')
  })

  test('earlier outlines load on demand, recover separately and are picked only on their side', async ({
    page,
    context,
  }) => {
    await fixtures(page)
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    let calls = 0
    await page.route(/\/odb-v3(?:-[-\w]+)?\.json$/i, (route) => {
      if (++calls === 1) return route.fulfill({ status: 503 })
      return route.continue()
    })
    await page.goto(open + '&camera=41.4,351.1,0,0.1,450&layers=buildings')
    await render(page)
    await page.keyboard.press('p')
    await expect(button(page, 'Release lens')).toBeVisible()
    await page.keyboard.press('p')
    await expect(button(page, 'Pin lens')).toBeVisible()
    expect(calls).toBe(0)
    await button(page, 'Compare').click()
    await button(page, 'Retry comparison').click()
    const slider = page.getByRole('slider', { name: 'Earlier building share' })
    await expect(slider).toHaveAttribute('aria-valuenow', '50')
    expect(calls).toBe(2)
    const canvas = page.locator(ready)
    const record = page.getByRole('complementary', { name: 'Selected feature' })
    await slider.press('End')
    await canvas.click()
    await expect(record).toContainText('Archived building #857500')
    await expect(record).toContainText('2024-12-04')
    await button(page, 'Share this view').click()
    const link = await page.evaluate(() => navigator.clipboard.readText())
    expect(new URL(link).searchParams.get('pick')).toBe('odb3-857500')
    await page.goto(link)
    await render(page)
    await expect(record).toContainText('Archived building #857500')
    await slider.press('Home')
    await expect(record).toHaveCount(0)
    await canvas.click()
    await expect(record).toContainText('City Hall')
    await button(page, 'Close building comparison').click()
    await expect(slider).toHaveCount(0)
    await button(page, 'Find in Prince George').click()
    await page.getByRole('combobox').fill('EV charging')
    await page.keyboard.press('Enter')
    await expect(record).toContainText('EV charging')
  })

  test('presentation keeps a pinned map, pauses motion and shares the generalised layers', async ({
    page,
    context,
  }) => {
    const calls = await fixtures(page)
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    await page.goto(open + '&pin=40,352&layers=buildings,water,roads,hydrants,catchBasins,covers')
    await render(page)
    const key = page.locator('.city-layer-key').filter({ hasText: 'Bands show shared cells' })
    await expect(key).toContainText('Hydrants · 1,396 records')
    await expect(key).toContainText('Catch basins · 3,864 records')
    await expect(key).toContainText('Cover sites · 5,095 records')
    await button(page, 'Prince George').click()
    await button(page, 'Presentation view').click()
    await expect(button(page, 'Exit presentation view')).toBeVisible()
    await expect(key).toBeHidden()
    const compass = page.locator('button[aria-label="Face north"]')
    const bearing = await compass.getAttribute('title')
    await button(page, 'Turn 15 degrees').click()
    await expect.poll(() => compass.getAttribute('title')).not.toBe(bearing)
    await button(page, 'Share this view').click()
    const q = new URL(await page.evaluate(() => navigator.clipboard.readText())).searchParams
    expect(q.get('poster')).toBe('1')
    expect(q.get('pin')).toBe('40,352')
    expect(q.get('layers')?.split(',')).toEqual(expect.arrayContaining(['hydrants', 'catchBasins', 'covers']))
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const orbit = button(page, 'Orbit the city')
    await expect(orbit).toHaveAttribute('aria-pressed', 'false')
    const before = await compass.getAttribute('title')
    await orbit.click()
    await expect(orbit).toHaveAttribute('aria-pressed', 'true')
    await expect.poll(() => compass.getAttribute('title')).not.toBe(before)
    await page.locator(ready).click({ position: { x: 455, y: 250 } })
    await expect(orbit).toHaveAttribute('aria-pressed', 'false')
    await page.keyboard.press('Escape')
    await expect(key).toBeVisible()
    await expect(button(page, 'Release lens')).toBeVisible()
    expect(calls.permits).toBe(1)
  })

  test('completed new-building permits stay distinct from 90-day issues and parcel dates', async ({
    page,
    context,
  }) => {
    await fixtures(page)
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    await page.goto(open + '&completed=2020')
    await render(page)
    const dock = page.locator('.city-age')
    const slider = page.getByRole('slider', { name: 'Permits completed through year' })
    await expect(slider).toHaveValue('2020')
    await expect(dock).toContainText('304 of 571 files')
    await expect(button(page, 'New permits')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('[data-base-layer="completions"]')).toBeVisible()
    await expect(page.locator('[data-base-layer="permits"]')).toHaveCount(0)
    await slider.press('Home')
    await expect(slider).toHaveValue('2012')
    await expect(dock).toContainText('7 of 571 files')
    await button(page, 'Collapse timeline chart').click()
    await expect(dock.locator('[data-graphkit=section]')).toHaveCount(0)
    await expect(slider).toBeVisible()
    await button(page, 'Show address').click()
    await expect(page.locator('.city-files')).toContainText('completed through 2012')
    await button(page, 'Close record').click()
    await page.getByRole('combobox', { name: 'Inspect an address' }).click()
    await page.getByRole('option', { name: / · 1$/ }).first().click()
    await expect(page.locator('.city-files')).toContainText('completed through 2012')
    await button(page, 'Expand timeline chart').click()
    await expect(dock.locator('[data-graphkit=section]')).toBeVisible()
    await slider.press('End')
    await expect(dock).toContainText('571 of 571 files')
    await expect(page.locator('.city-permit-key')).toContainText('571 files at 448 addresses')
    await button(page, 'Share this view').click()
    const link = new URL(await page.evaluate(() => navigator.clipboard.readText()))
    expect(link.searchParams.get('completed')).toBe('2026')
    expect(link.searchParams.has('built')).toBe(false)
    expect(link.searchParams.has('installed')).toBe(false)
    await button(page, 'Close completion years').click()
    await expect(page.locator('[data-base-layer="completions"]')).toHaveCount(0)
    await expect(page.locator('[data-base-layer="permits"]')).toBeVisible()
    await button(page, 'Years').click()
    await button(page, 'New permits').click()
    await expect(slider).toHaveValue('2026')
  })

  test('an unavailable parcel supplement leaves utility years, sharing and the earlier inventory usable', async ({
    page,
    context,
  }) => {
    await fixtures(page)
    await context.grantPermissions(['clipboard-write', 'clipboard-read'])
    let refused = 0
    await page.route(parcelYears, (route) => {
      refused++
      return route.fulfill({ status: 503 })
    })
    await page.goto(open + '&colour=year&built=1981&pick=b-148053')
    await render(page)
    expect(refused).toBeGreaterThan(0)
    await expect(page.locator('.city-age')).toBeHidden()
    await expect(page.getByRole('complementary', { name: 'Selected feature' })).toContainText(
      'Unavailable in this edition',
    )
    await button(page, 'Close record').click()
    await button(page, 'Years').click()
    const slider = page.getByRole('slider', { name: 'Mains installed through year' })
    await expect(slider).toHaveValue('2026')
    await slider.press('Home')
    await expect(slider).toHaveValue('1955')
    await expect(page.locator('.city-age')).toContainText('85 of 12,746 dated')
    await expect(page.locator('.city-age')).toContainText('12 undated in grey')
    await expect(button(page, 'Parcel years')).toHaveCount(0)
    await button(page, 'Share this view').click()
    const link = await page.evaluate(() => navigator.clipboard.readText())
    expect(new URL(link).searchParams.get('installed')).toBe('1955')
    await page.goto(link)
    await render(page)
    await expect(slider).toHaveValue('1955')
    await slider.press('ArrowRight')
    await expect(slider).toHaveValue('1956')
    await button(page, 'Compare').click()
    await expect(page.getByRole('slider', { name: 'Earlier building share' })).toBeVisible()
  })

  test.describe('touch', () => {
    test.use({ hasTouch: true })

    test('Years fits a narrow phone and leaves the camera target clear in landscape', async ({ page }) => {
      await fixtures(page)
      await page.setViewportSize({ width: 320, height: 568 })
      await page.goto(open + '&completed=2026')
      await render(page)
      const canvas = page.locator(ready)
      const checkPanels = async (width: number, height: number) => {
        // The outer grid hides overflow, so a document scrollWidth check misses clipped controls.
        await expect(canvas).toHaveCSS('width', width + 'px')
        for (const selector of ['.city-viewpoint', '.city-dock', '.city-tools']) {
          const bounds = await page.locator(selector).evaluate((el) => {
            const { left, right, bottom } = el.getBoundingClientRect()
            return { left, right, bottom, overflow: el.scrollWidth - el.clientWidth }
          })
          expect(bounds.left, selector).toBeGreaterThan(0)
          expect(bounds.right, selector).toBeLessThan(width)
          expect(bounds.bottom, selector).toBeLessThan(height)
          expect(bounds.overflow, selector).toBeLessThanOrEqual(1)
        }
      }
      const targetClear = () =>
        canvas.evaluate((el) => {
          const bounds = el.getBoundingClientRect()
          return document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2) === el
        })
      await expect(button(page, 'Show address')).toBeInViewport()
      await checkPanels(320, 568)
      await button(page, 'Mains').click()
      await expect(page.getByRole('slider', { name: 'Mains installed through year' })).toBeVisible()
      await checkPanels(320, 568)
      await page.setViewportSize({ width: 844, height: 390 })
      await checkPanels(844, 390)
      await expect.poll(targetClear).toBe(true)
      await button(page, 'Expand timeline chart').click()
      await expect(page.locator('.city-age [data-graphkit=section]')).toBeVisible()
      await checkPanels(844, 390)
      await expect.poll(targetClear).toBe(true)
    })

    test('the bus timetable uses the local service day independently of preview lighting', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await fixtures(page)
      let calls = 0
      await page.route(/\/schedule(?:-[-\w]+)?\.json$/i, (route) => {
        if (route.request().resourceType() !== 'fetch') return route.continue()
        if (++calls === 1) return route.fulfill({ status: 503 })
        return route.continue()
      })
      await page.goto(open + '&light=0')
      await render(page)
      await expect(page.getByText('Utilities · not to scale')).toBeInViewport()
      await expect(page.locator('.city-bar')).toContainText('00:00')
      await button(page, 'Now').click()
      const sun = page.getByLabel('Sun elevation', { exact: true })
      await expect(sun).toContainText('above horizon')
      await expect(sun).toContainText('below horizon')
      await button(page, 'Close current conditions').click()
      expect(calls).toBe(0)
      await button(page, 'Find in Prince George').click()
      await page.getByRole('combobox').fill('Downtown Exchange Bay A')
      await page.keyboard.press('Enter')
      const board = page.getByRole('region', { name: 'Scheduled departures' })
      await expect(board).toContainText('Timetable unavailable')
      await button(page, 'Retry timetable').click()
      await expect(board).toContainText('11:36')
      await expect(board).toContainText('15 · UNBC')
      await expect(board).toContainText('11:42')
      await expect(board).toContainText('11:47')
      const queensway = board.getByRole('button', { name: /47 · Queensway/ })
      await queensway.click()
      await expect(queensway).toHaveAttribute('aria-pressed', 'true')
      await expect(board).toContainText('Route 47 from this stop')
      await button(page, 'View route on map').click()
      await expect(board).toBeHidden()
      const stop = page.getByRole('button', { name: /Downtown Exchange Bay A.*Route 47/ })
      await expect(stop).toBeInViewport()
      await button(page, 'Live').click()
      await expect(page.locator('.city-bar')).not.toContainText('00:00')
      await stop.click()
      await expect(queensway).toHaveAttribute('aria-pressed', 'true')
      expect(calls).toBe(2)
    })

    test('mobile sheets, search, time filter and measuring against a visible GraphKit profile', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await fixtures(page)
      // Synthetic dates exercise the optional parcel edition without publishing assessment matches.
      await page.route(parcelYears, (route) =>
        route.fulfill({
          json: {
            asOf: '2026-12-31',
            outlines: 14449,
            pairs: [
              [146306, 1914],
              [146310, 2003],
              [146312, 2025],
            ],
          },
        }),
      )
      await page.goto(open)
      await render(page)
      await button(page, 'Layers').click()
      await expect(page.getByRole('slider', { name: 'Lens radius' })).toBeVisible()
      await button(page, 'Now').click()
      await expect(page.getByRole('slider', { name: 'Lens radius' })).toHaveCount(0)
      await expect(feed(page, 'permits')).toContainText('Citywide')
      await button(page, 'Close current conditions').click()
      await button(page, 'Find in Prince George').click()
      await page.getByRole('combobox').fill('city hall')
      await page.keyboard.press('Enter')
      await expect(page.getByRole('complementary', { name: 'Selected feature' })).toContainText('1100 Patricia Blvd')
      await button(page, 'Close record').click()
      await button(page, 'Years').click()
      const year = page.getByRole('slider', { name: 'Buildings through year' })
      await year.press('Home')
      await expect(year).toHaveValue('1914')
      await expect(page.locator('.city-age')).toContainText('undated')
      await button(page, 'Mains').click()
      const mains = page.getByRole('slider', { name: 'Mains installed through year' })
      await mains.press('Home')
      await expect(mains).toHaveValue('1955')
      await button(page, 'Parcel years').click()
      await expect(year).toHaveValue('2025')
      await button(page, 'Profile').click()
      const canvas = page.locator(ready)
      await canvas.tap({ position: { x: 65, y: 230 } })
      await canvas.tap({ position: { x: 285, y: 358 } })
      const plot = page.locator('.city-profile [data-graphkit=section] svg[role=slider]')
      await expect(plot).toBeVisible()
      const box = await plot.boundingBox()
      expect(box?.width).toBeGreaterThan(260)
      expect(box?.height).toBeGreaterThan(90)
      await plot.press('Home')
      await expect(page.locator('.city-profile')).toContainText('m elevation')
      await button(page, 'Undo point').click()
      await expect(plot).toHaveCount(0)
      await button(page, 'Close profile').click()
      await button(page, 'City tour').click()
      await expect(page.locator('.city-tour')).toContainText('City Hall')
      await button(page, 'Next stop').click()
      await expect(page.locator('.city-tour')).toContainText('Wood Innovation')
      await button(page, 'End tour').click()
      await expect(page.locator('.city-tour')).toHaveCount(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    })
  })
  test('an interrupted downtown download can be retried without entering replay', async ({ page }) => {
    await fixtures(page)
    let failures = 0
    await page.route(/\/downtown(?:-[a-z_0-9-]+)?\.json$/i, (route) => {
      if (failures++ === 0) return route.fulfill({ status: 503 })
      return route.continue()
    })
    await page.goto(open)
    await expect(page.getByRole('alert').filter({ hasText: 'load Prince George' })).toBeVisible({ timeout: 50000 })
    await button(page, 'Retry').click()
    await render(page)
    await button(page, 'Data and sources').click()
    await expect(page.getByRole('dialog')).toContainText('Open Government Licence')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})
