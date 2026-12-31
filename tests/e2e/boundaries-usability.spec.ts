import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

async function addBcer(page: Page) {
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: /^BCER admin zones/ }).click()
  await page.getByRole('button', { name: /Done/ }).click()
  await expect(page.getByText('BCER admin zones · Administrative Zone · 4')).toBeVisible()
}

test('Boundaries opens from MISC and only the BCER comparison stays in Dev', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 920 })
  await page.goto('/dev', { waitUntil: 'domcontentloaded' })
  await expect(page.locator('a[href="/dev/boundaries/bcer"]')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open Boundaries', exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: 'MISC', exact: true }).click()
  await page.getByRole('button', { name: 'Boundaries', exact: true }).click()
  await expect(page.getByText('No boundary layers selected.')).toBeVisible()
  await expect(page).toHaveURL('/misc?tab=boundaries')
})

test('the mobile MISC menu opens the empty boundary explorer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Main menu' }).click()
  await page.getByRole('button', { name: 'MISC', exact: true }).click()
  await page.getByRole('link', { name: 'Boundaries', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeVisible()
  await expect(page).toHaveURL('/misc?tab=boundaries')
  await page.getByRole('button', { name: 'Main menu' }).click()
  await expect(page.getByRole('link', { name: 'Open in PGMaps Field' })).toHaveCount(0)
})

test('an empty legacy share drops only the boundary state', async ({ page }) => {
  const emptyState =
    '1.lz.N4IgbgpgTgzglgewHYgFwEYA0ICGBjAFzkgGUEBXKPCGNAbQF1sYKqIAZCSAG1tWAC%2BzVtQDyAB3xwiNNIOwQkOAEbcIAEwDCimORgAFHFEUFOPPo2YQ1hDfoTcAngHNkAMQR49s1JZBwWbhwCOwcXd09vCyYQAAs4dXVFeydXJA8vGB8-LJsQ9QBJdTQkcm5uKzy7IxMikrLuASA'
  await page.goto(`/dev/boundaries?s=${emptyState}&ref=example#map`)
  await expect(page.getByText('No boundary layers selected.')).toBeVisible()
  await expect(page).toHaveURL('/misc?ref=example&tab=boundaries#map')
})

test('boundary links restore layers on Back and clear the token with the last layer', async ({ page }) => {
  await page.goto('/misc?tab=boundaries')
  await addBcer(page)
  await expect(page).toHaveURL(/tab=boundaries&s=.+/)
  await page.getByRole('button', { name: 'Network', exact: true }).click()
  await expect(page).toHaveURL('/misc?tab=network')
  await page.goBack()
  await expect(page.getByText('BCER admin zones · Administrative Zone · 4')).toBeVisible()
  await page.getByRole('button', { name: 'Remove BCER admin zones', exact: true }).click()
  await expect(page).toHaveURL('/misc?tab=boundaries')
})

for (const width of [320, 390, 1024, 1440]) {
  test(`comparison remains usable at ${width}px and only computes on request`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    const workers: string[] = []
    page.on('worker', (worker) => {
      if (worker.url().includes('boundaryDifference')) workers.push(worker.url())
    })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/misc?tab=boundaries')
    await addBcer(page)
    await page.getByRole('button', { name: 'Compare', exact: true }).first().click()
    await page.getByRole('button', { name: 'Compare', exact: true }).first().click()
    expect(workers).toHaveLength(0)
    const details = page.locator('[data-boundary-details]')
    await expect(details.getByRole('heading', { name: 'Compare selected boundaries' })).toBeVisible()
    const show = details.getByRole('button', { name: 'Show diff', exact: true })
    await show.click()
    await expect(details.getByText('Overlap', { exact: true })).toBeVisible()
    expect(workers).toHaveLength(1)
    await page.getByRole('slider', { name: 'BCER admin zones fill opacity' }).evaluate((element) => {
      const input = element as HTMLInputElement
      input.value = '0.4'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await expect(details.getByText('Overlap', { exact: true })).toBeVisible()
    expect(workers).toHaveLength(1)
    await expect(details.getByText('Only A', { exact: true })).toBeVisible()
    const rect = await details.getByRole('button', { name: 'Hide diff' }).boundingBox()
    expect(rect!.x).toBeGreaterThanOrEqual(0)
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(width)
    if (width < 768) expect(rect!.height).toBeGreaterThanOrEqual(44)
    await details.getByRole('button', { name: 'Clear comparison' }).click()
    await expect(details.getByRole('heading', { name: 'Compare selected boundaries' })).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('a failed boundary source waits for explicit retry', async ({ page }) => {
  let attempts = 0
  await page.route('**/data/boundaries/BCER/*.geojson', async (route) => {
    attempts++
    if (attempts === 1) await route.fulfill({ status: 503, body: 'Unavailable' })
    else await route.continue()
  })
  await page.goto('/misc?tab=boundaries')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: /^BCER admin zones/ }).click()
  await page.getByRole('button', { name: /Done/ }).click()
  const retry = page.getByRole('button', { name: 'Retry BCER admin zones' })
  await expect(retry).toBeVisible()
  await page.waitForTimeout(500)
  expect(attempts).toBe(1)
  await retry.click()
  await expect(page.getByText('BCER admin zones · Administrative Zone · 4')).toBeVisible()
  expect(attempts).toBe(2)
})

test('boundary pages reach past the old cutoff and filters reset paging', async ({ page }) => {
  await page.goto('/misc?tab=boundaries')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Choose a level for Census boundaries' }).click()
  await page.getByRole('button', { name: 'Census Subdivision', exact: true }).click()
  await page.getByRole('button', { name: /Done/ }).click()
  const paging = page.getByRole('navigation', { name: 'Census boundaries boundary pages' })
  await expect(paging).toBeVisible({ timeout: 45_000 })
  await expect(page.getByRole('button', { name: 'Compare', exact: true })).toHaveCount(20)
  for (let i = 0; i < 6; i++) await paging.getByRole('button', { name: 'Next' }).click()
  await expect(paging).toContainText('7 / 259')
  await page.getByRole('button', { name: 'On the map', exact: true }).click()
  await page.getByLabel('Filter boundaries on the map').fill('Prince George')
  await expect(paging).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Prince George/ }).first()).toBeVisible()
})

test('census chunk loading has bounded concurrency and retries only failed chunks on request', async ({ page }) => {
  const attempts = new Map<string, number>()
  let inFlight = 0
  let peak = 0
  await page.route('**/data/census/bc-da-simplified/**', async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path.endsWith('manifest.json')) {
      await route.fulfill({
        json: {
          features: 8,
          rawBytes: 8000,
          gzipBytes: 1000,
          chunks: Array.from({ length: 8 }, (_, i) => ({
            id: `${i}`,
            path: `chunks/test-${i}.geojson`,
            bbox: [-180, -85, 180, 85],
            featureCount: 1,
            rawBytes: 1000,
            gzipBytes: 125,
          })),
        },
      })
      return
    }
    attempts.set(path, (attempts.get(path) ?? 0) + 1)
    inFlight++
    peak = Math.max(peak, inFlight)
    await new Promise((resolve) => setTimeout(resolve, 100))
    inFlight--
    if (path.endsWith('test-0.geojson') && attempts.get(path) === 1) {
      await route.fulfill({ status: 503, body: 'Unavailable' })
    } else {
      await route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { boundaryCode: path, boundaryName: path },
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [-125, 54],
                    [-124, 54],
                    [-124, 55],
                    [-125, 55],
                    [-125, 54],
                  ],
                ],
              },
            },
          ],
        },
      })
    }
  })
  await page.goto('/misc?tab=boundaries')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: 'Choose a level for Census boundaries' }).click()
  await page.getByRole('button', { name: 'Dissemination Area', exact: true }).click()
  await page.getByRole('button', { name: /Done/ }).click()
  await expect.poll(() => attempts.size).toBe(8)
  await expect(page.getByRole('button', { name: 'Retry Census boundaries' })).toBeVisible()
  await page.waitForTimeout(500)
  expect([...attempts.values()]).toEqual(Array(8).fill(1))
  expect(peak).toBeLessThanOrEqual(4)
  await page.getByRole('button', { name: 'Retry Census boundaries' }).click()
  await expect(page.getByText('Census boundaries · Dissemination Area · 8')).toBeVisible()
  expect([...attempts.values()].reduce((sum, value) => sum + value, 0)).toBe(9)
})

test('failed census parent outlines do not enter a retry loop', async ({ page }) => {
  let attempts = 0
  await page.route('**/data/census/bc-da-simplified/manifest.json', (route) =>
    route.fulfill({
      json: {
        features: 0,
        chunks: [],
        parentBoundaries: [{ level: 'cd', label: 'Census Division', path: 'parents/test-cd.geojson', features: 0 }],
      },
    }),
  )
  await page.route('**/data/census/bc-da-simplified/parents/test-cd.geojson', (route) => {
    attempts++
    return attempts === 1
      ? route.fulfill({ status: 503, body: 'Unavailable' })
      : route.fulfill({ json: { type: 'FeatureCollection', features: [] } })
  })
  // Shared state: census DA source with the CD parent outline enabled.
  await page.goto(
    '/dev/boundaries?s=1.lz.N4IgbgpgTgzglgewHYgFwEYA0ICGBjAFzkgGUEBXKPCGNAbRGqRnNoF1sYKqIAZCSABtaqUExYiQAExwgAvtghIcAI0EQpAYSUSACjihKC-ISIZ4pINnKA',
  )
  const retry = page.getByRole('button', { name: 'Retry Census Division outline' })
  await expect(retry).toBeVisible()
  await page.waitForTimeout(500)
  expect(attempts).toBe(1)
  await retry.click()
  await expect(retry).toHaveCount(0)
  expect(attempts).toBe(2)
})

test('hiding a pending comparison terminates its worker and discards late results', async ({ page }) => {
  await page.route('**/boundaryDifference.worker-*.js', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'self.onmessage = () => { /* Deliberately wait for cancellation. */ }',
    }),
  )
  await page.goto('/misc?tab=boundaries')
  await addBcer(page)
  await page.getByRole('button', { name: 'Compare', exact: true }).first().click()
  await page.getByRole('button', { name: 'Compare', exact: true }).first().click()
  const spawned = page.waitForEvent('worker', (worker) => worker.url().includes('boundaryDifference'))
  await page.getByRole('button', { name: 'Show diff', exact: true }).click()
  const worker = await spawned
  await expect(page.getByRole('status').filter({ hasText: 'Calculating comparison' })).toBeVisible()
  const closed = worker.waitForEvent('close')
  await page.getByRole('button', { name: 'Hide diff', exact: true }).click()
  await closed
  await expect(page.getByText('Overlap', { exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Show diff', exact: true })).toBeVisible()
})

test('global boundary search exposes later pages and resets for a new query', async ({ page }) => {
  await page.goto('/misc?tab=boundaries')
  const search = page.getByLabel('Search all boundaries')
  await search.fill('River')
  const pagination = page.getByRole('navigation', { name: 'Boundary search pages' })
  await expect(pagination).toBeVisible()
  const results = page.locator('[data-boundary-search-results]')
  await expect(results.getByRole('button')).toHaveCount(20)
  for (let i = 0; i < 3; i++) await pagination.getByRole('button', { name: 'Next' }).click()
  await expect(pagination).toContainText('4 /')
  await expect(results.getByRole('button')).toHaveCount(20)
  await search.fill('Nechako')
  await expect(pagination).toContainText('1 /')
})

test('two active layers wait for an explicit whole-layer comparison', async ({ page }) => {
  const workers: string[] = []
  page.on('worker', (worker) => {
    if (worker.url().includes('boundaryDifference')) workers.push(worker.url())
  })
  await page.route('**/data/boundaries/BC/regional_districts.geojson', (route) =>
    route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { ADMIN_AREA_ABBREVIATION: 'TEST', ADMIN_AREA_NAME: 'Test region' },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-126, 53],
                  [-120, 53],
                  [-120, 58],
                  [-126, 58],
                  [-126, 53],
                ],
              ],
            },
          },
        ],
      },
    }),
  )
  await page.goto('/misc?tab=boundaries')
  await addBcer(page)
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: /^Regional district / }).click()
  await page.getByRole('button', { name: /Done/ }).click()
  const compare = page.getByRole('button', { name: 'Show where these two differ', exact: true })
  await expect(compare).toBeEnabled()
  expect(workers).toHaveLength(0)
  await compare.click()
  await expect(page.getByText('Overlap', { exact: true })).toBeVisible()
  expect(workers).toHaveLength(1)
  await expect(page.getByRole('heading', { name: 'Diff active layers', exact: true })).toBeVisible()
})

test('the level ladder follows one area down and back up, and the link keeps the cut', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/misc?tab=boundaries')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: /^Health boundaries/ }).click()
  await page.getByRole('button', { name: /Done/ }).click()

  const card = page.locator('[data-boundary-layer="bcHealth"]')
  const ladder = card.getByRole('group', { name: 'Health boundaries level' })
  await expect(ladder.getByRole('button')).toHaveText(['Health Authority5', 'HSDA16', 'LHA89', 'CHSA231'])
  await expect(card).toContainText('5 areas,')

  // Down: only the areas inside the one picked, and the cut holds on the next level too.
  await page
    .getByRole('button', { name: /^Northern/ })
    .first()
    .click()
  const popup = page.locator('.maplibregl-popup')
  await popup.getByRole('button', { name: 'Show each HSDA inside' }).click()
  await expect(card).toContainText('Only inside Northern')
  await expect(card).toContainText('3 of 16 areas')
  await ladder.getByRole('button', { name: /^LHA/ }).click()
  await expect(card).toContainText('Only inside Northern')
  const shared = page.url()

  // Up: a parent on the path opens that parent on its own level.
  await page
    .getByRole('button', { name: /^Prince George/ })
    .first()
    .click()
  await popup.getByRole('button', { name: 'Northern Interior' }).click()
  await expect(ladder.getByRole('button', { name: /^HSDA/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(popup).toContainText('Northern Interior')
  await expect(card).not.toContainText('Only inside')

  await page.goto('about:blank')
  await page.goto(shared)
  await expect(card).toContainText('Only inside Northern')
})

test('levels that do not nest are not drawn as a hierarchy, and overlapping areas have no total', async ({ page }) => {
  await page.goto('/misc?tab=boundaries')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await page.getByRole('button', { name: /^School catchments/ }).click()
  await page.getByRole('button', { name: 'Choose a level for Named watersheds' }).click()
  await page.getByRole('button', { name: 'Stream Order 9', exact: true }).click()
  await page.getByRole('button', { name: /Done/ }).click()

  const schools = page.locator('[data-boundary-layer="cityPG"]')
  await expect(schools.getByRole('group', { name: 'School catchments map' }).getByRole('button')).toHaveText([
    'Elementary',
    'Secondary',
  ])
  await expect(schools).toContainText('in all')
  const rivers = page.locator('[data-boundary-layer="namedWatershed"]')
  await expect(rivers).toContainText('Stream Order 9')
  await expect(rivers).toContainText('Areas of one level overlap, so there is no total.')
  await expect(rivers).not.toContainText('in all')
  // The layer drawn on top is the first in the list.
  await expect(page.locator('[data-boundary-layer]').first()).toHaveAttribute('data-boundary-layer', 'namedWatershed')
  await rivers.getByRole('button', { name: 'Move Named watersheds down' }).click()
  await expect(page.locator('[data-boundary-layer]').first()).toHaveAttribute('data-boundary-layer', 'cityPG')

  await rivers.getByRole('slider', { name: 'Named watersheds level' }).press('ArrowRight')
  await expect(rivers).toContainText('Stream Order 10')
})

test('census levels say what they cover, and an area outside BC opens no BC-only level', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/misc?tab=boundaries&source=census&level=csd')
  const ladder = page.locator('[data-boundary-layer="census"]').getByRole('group', { name: 'Census boundaries level' })
  await expect(ladder.getByRole('button', { name: /^Division/ })).toHaveText(/29 in BC$/)
  await expect(ladder.getByRole('button', { name: /^Subdivision/ })).toHaveText(/5,161 in Canada$/)
  // The ladder keeps inside its card: a name that runs past it scrolls the whole sidebar sideways.
  const card = page.locator('[data-boundary-layer="census"]')
  expect(await card.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0)

  const search = page.getByLabel('Search all boundaries')
  const results = page.locator('[data-boundary-search-results]')
  const popup = page.locator('.maplibregl-popup')
  await search.fill('3520005')
  await results
    .getByRole('button', { name: /^Toronto/ })
    .first()
    .click()
  await expect(popup).toContainText('3520005')
  await expect(popup.getByRole('button', { name: /^Show each/ })).toHaveCount(0)

  await search.fill('5953023')
  await results
    .getByRole('button', { name: /^Prince George/ })
    .first()
    .click()
  await expect(popup).toContainText('5953023')
  await expect(popup.getByRole('button', { name: 'Show each Census Tract inside' })).toBeVisible()
})

test('the boundary search runs in a worker, and Select all takes every match, not one page', async ({ page }) => {
  const workers: string[] = []
  page.on('worker', (worker) => workers.push(worker.url()))
  await page.goto('/misc?tab=boundaries')
  const search = page.getByLabel('Search all boundaries')
  await search.fill('Nechako')
  const found = page.getByText(/^\d+ matches$/)
  await expect(found).toBeVisible()
  expect(workers.filter((url) => url.includes('boundarySearch'))).toHaveLength(1)
  const total = Number((await found.textContent())!.match(/\d+/)![0])
  expect(total).toBeGreaterThan(20)
  await page.getByRole('button', { name: 'Select all', exact: true }).click()
  await expect(page.getByText(new RegExp(`^${total} boundaries in \\d+ layers$`))).toBeVisible()
})
