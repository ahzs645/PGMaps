import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

async function stubBasemap(page: Page) {
  // A glyphs URL is required, or the style never finishes loading.
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: { version: 8, sources: {}, layers: [], glyphs: 'https://map-table-test.invalid/{fontstack}/{range}.pbf' },
    }),
  )
  await page.route('https://map-table-test.invalid/**', (route) => route.fulfill({ body: Buffer.alloc(0) }))
}

const pane = (page: Page) => page.locator('[data-panel="data-table-panel"]')
const headerWidths = (scope: ReturnType<typeof pane>) =>
  scope
    .getByRole('columnheader')
    .evaluateAll((cells) =>
      Object.fromEntries(
        cells.map((cell) => [(cell as HTMLElement).innerText.trim(), Math.round(cell.getBoundingClientRect().width)]),
      ),
    )

test('BCER keeps the map above the filters and the full well table below them', async ({ page }) => {
  await stubBasemap(page)
  const wells = [
    { waNum: 101, wellName: 'North', surfLon: -122, surfLat: 57, orientation: 'HZ', gasProd3Yr: 2, gasProd5Yr: 3 },
    { waNum: 102, wellName: 'South', surfLon: null, surfLat: null, orientation: null, gasProd3Yr: 0, gasProd5Yr: 0 },
  ]
  await page.route('**/BCER/data/**', (route) => {
    const url = route.request().url()
    const json = url.endsWith('/wells/search.json.gz')
      ? wells
      : url.endsWith('/manifest.json.gz')
        ? { batches: [] }
        : {}
    return route.fulfill({ json })
  })
  await page.goto('/dev/bcer/')
  const browser = page.getByRole('region', { name: 'Well browser' })
  const map = browser.locator('.maplibregl-canvas')
  const search = browser.getByRole('textbox', { name: 'Search wells by name or WA number' })
  const table = browser.getByRole('table')
  await expect(table).toHaveAttribute('aria-rowcount', '2')
  await expect(map).toBeVisible()
  expect((await map.boundingBox())!.y).toBeLessThan((await search.boundingBox())!.y)
  expect((await search.boundingBox())!.y).toBeLessThan((await table.boundingBox())!.y)

  const results = browser.getByRole('region', { name: 'Oil and gas wells' })
  const filters = results.getByRole('button', { name: 'More filters' })
  const tableSearch = results.getByRole('button', { name: 'Search table' })
  expect((await filters.boundingBox())!.y).toBe((await tableSearch.boundingBox())!.y)
  await results.getByRole('button', { name: 'Producing only' }).click()
  await expect(table).toHaveAttribute('aria-rowcount', '1')
  await expect(table).toContainText('North')
  await results.getByRole('button', { name: 'Clear 1 filter' }).click()
  await tableSearch.click()
  const query = results.getByRole('textbox', { name: 'Search table' })
  await query.fill('Vertical')
  await expect(table).toHaveAttribute('aria-rowcount', '1')
  await expect(table).toContainText('South')
  await query.press('Escape')
  await expect(table).toHaveAttribute('aria-rowcount', '2')

  await table.getByRole('cell', { name: '101' }).click()
  await expect(browser.getByLabel('Selected well WA 101')).toBeInViewport()
  await page.getByRole('button', { name: 'Close details' }).click()
  await search.fill('South')
  await expect(table).toHaveAttribute('aria-rowcount', '1')
  await table.getByRole('cell', { name: '102' }).click()
  await expect(page).toHaveURL(/[?&]row=102\b/)
  await expect(page.getByText(/WA 102 has no detail record/)).toBeVisible()
  await expect(browser.getByLabel(/Selected well WA/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Close details' }).click()
  await expect(page).not.toHaveURL(/[?&](well|row)=/)
  await expect(search).toHaveValue('South')
  await expect(table).toHaveAttribute('aria-rowcount', '1')

  await page.goto('/dev/bcer/?table=wells&row=101')
  await expect(table.getByRole('row', { selected: true })).toContainText('North')
  await expect(map).toBeVisible()
  await expect(browser.getByLabel('Selected well WA 101')).toBeVisible()

  await page.setViewportSize({ width: 390, height: 844 })
  await tableSearch.click()
  await query.fill('missing well')
  await expect(table).toHaveAttribute('aria-rowcount', '0')
  await results.scrollIntoViewIfNeeded()
  await expect(results.getByText('No rows', { exact: true })).toBeInViewport({ ratio: 1 })
})

test('BCER profile tables open wells without restoring an earlier table selection', async ({ page }) => {
  await stubBasemap(page)
  const well = {
    waNum: 203,
    wellName: 'East well',
    operator: 'East Energy',
    operatorId: 5,
    gasProd3Yr: 9,
    gasProd5Yr: 12,
  }
  const summary = { operator: well.operator, operatorId: 5, wellCount: 1, horizontalCount: 1, verticalCount: 0 }
  const files: Record<string, unknown> = {
    'wells/search': [well],
    'operators/5': { summary, wells: [well], areaBreakdown: [], formationBreakdown: [], orientationBreakdown: [] },
    'wells/detail/manifest': { batches: [] },
  }
  await page.route('**/BCER/data/**', (route) => {
    const key = route.request().url().split('/BCER/data/')[1].replace('.json.gz', '')
    return route.fulfill({ json: files[key] ?? {} })
  })
  await page.goto('/dev/bcer/?view=operators&table=wells&row=101&well=101')
  const operators = page.getByRole('region', { name: 'Operators', exact: true })
  await operators.getByRole('cell', { name: 'East Energy' }).click()
  await expect(page).toHaveURL(/[?&]operator=5\b/)
  await expect(page).toHaveURL(/[?&]row=101\b/)
  const profile = page.getByRole('article', { name: 'Operator East Energy' })
  await profile.getByRole('cell', { name: 'East well' }).click()
  await expect(page).toHaveURL(/[?&]well=203\b/)
  await expect(page).not.toHaveURL(/[?&]row=/)
  await page.reload()
  await expect(page.getByRole('row', { selected: true })).toContainText('East well')
})

for (const width of [1280, 390, 320]) {
  test.describe(`map table controls at ${width}px`, () => {
    const touch = width < 640
    test.use({ viewport: { width, height: 844 }, hasTouch: touch, isMobile: touch })

    test('keeps the filters level and the menu in reach when searching', async ({ page }) => {
      await stubBasemap(page)
      await page.goto('/foodmap')
      await page.getByRole('button', { name: 'Open table' }).click()
      const options = page.getByRole('button', { name: 'Table options' })
      const scope = page.getByRole('group', { name: 'View mode' })
      const search = page.getByRole('button', { name: 'Search table' })
      const height = touch ? '48px' : '36px'
      await expect(scope).toHaveCSS('height', height)
      await expect(search).toHaveCSS('height', height)
      await expect(options).toHaveCSS('height', height)
      await expect(options).toBeInViewport({ ratio: 1 })
      await search.click()
      const input = page.getByRole('textbox', { name: 'Search table' })
      await expect(input).toHaveCSS('height', height)
      await expect(input).toBeInViewport({ ratio: 1 })
      await expect(options).toBeInViewport({ ratio: 1 })
      await options.click()
      await expect(page.getByRole('menuitem', { name: /Download CSV/ })).toBeVisible()
    })
  })
}

test.describe('the map table on desktop', () => {
  test.use({ viewport: { width: 1280, height: 860 } })

  test('opens from the labelled map button with bookkeeping columns hidden', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/dev/data')
    const button = page.getByRole('button', { name: 'Open table' })
    await expect(button).toContainText('Table')
    await button.click()
    await expect(pane(page)).toContainText('31 rows')
    await expect(pane(page).getByRole('columnheader', { name: 'Community' })).toBeVisible()
    await expect(pane(page).getByRole('columnheader', { name: 'Global ID' })).toHaveCount(0)

    await pane(page).getByRole('button', { name: 'Table options' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Global ID' }).click()
    await expect(pane(page).getByRole('columnheader', { name: 'Global ID' })).toBeVisible()
  })

  test('a long value does not widen every column', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/dev/data')
    await page.getByRole('button', { name: 'Open table' }).click()
    await expect(pane(page)).toContainText('31 rows')
    await pane(page).getByRole('button', { name: 'Table options' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Global ID' }).click()
    await page.keyboard.press('Escape')

    const table = pane(page).getByRole('table')
    const scroller = pane(page).getByLabel('Data table pane')
    await expect
      .poll(() => scroller.evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(0)
    await expect(table).toBeVisible()
    // Spare width is shared out, so columns are not stuck at the 340px of a GUID.
    const widths = await headerWidths(pane(page))
    expect(
      new Set(
        Object.entries(widths)
          .filter(([name]) => name !== '#')
          .map(([, width]) => width),
      ).size,
    ).toBeGreaterThan(1)
  })

  test('downloads the rows and columns shown as CSV and Word', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/dev/data')
    await page.getByRole('button', { name: 'Open table' }).click()
    await expect(pane(page)).toContainText('31 rows')
    await pane(page).getByRole('button', { name: 'Search table' }).click()
    await pane(page).getByRole('textbox', { name: 'Search table' }).fill('austin')
    await expect(pane(page)).toContainText('2 of 31')

    await pane(page).getByRole('button', { name: 'Table options' }).click()
    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Download CSV (2 rows)' }).click()
    const download = await downloadPromise
    expect(download.suggestedFilename()).toBe('community-boundaries.csv')
    const lines = (await readFile(await download.path(), 'utf8')).replace('﻿', '').split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain('"Community"')
    expect(lines[0]).not.toContain('Global ID')
    expect(lines[1]).toContain('Austin')

    await pane(page).getByRole('button', { name: 'Table options' }).click()
    await page.getByRole('menuitem', { name: 'Export to Word (2 rows)…' }).click()
    const word = page.getByRole('dialog', { name: 'Export to Word' })
    await expect(word.getByLabel('Heading for Thumbnail')).toHaveCount(0)
    const pending = page.waitForEvent('download')
    await word.getByRole('button', { name: 'Download Word' }).click()
    const sheet = unzipSync(await readFile(await (await pending).path()))
    const xml = strFromU8(sheet['word/document.xml'])
    expect(xml.match(/<w:tr>/g)).toHaveLength(3)
    expect(xml).toContain('Austin')
    expect(xml).not.toContain('Global ID')
    expect(xml).not.toContain('Thumbnail')
  })

  test('keeps the open table and row in the URL and restores them from a link', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/dev/data')
    await page.getByRole('button', { name: 'Open table' }).click()
    await expect(page).toHaveURL(/[?&]table=community-boundaries/)
    await pane(page).getByRole('row').nth(3).click()
    await expect(page).toHaveURL(/[?&]row=/)
    const link = page.url()

    await page.goto(link)
    await expect(pane(page)).toContainText('31 rows')
    await expect(pane(page).locator('[role="row"][aria-selected="true"]')).toContainText('Austin East')

    await pane(page).getByRole('button', { name: 'Close', exact: true }).click()
    await expect(page).not.toHaveURL(/table=/)
  })
})

test.describe('a page that keeps its selection in the URL', () => {
  test.use({ viewport: { width: 1280, height: 860 } })

  test('a row click keeps both the page selection and the table row', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/airquality')
    await page.getByRole('button', { name: 'Open table' }).click()
    const firstRow = pane(page).getByRole('row').nth(1)
    await firstRow.waitFor()
    await firstRow.click()
    await expect(pane(page).locator('[role="row"][aria-selected="true"]')).toHaveCount(1)
    await expect(page).toHaveURL(/[?&]table=monitors/)
    await expect(page).toHaveURL(/[?&]row=/)
  })
})

test.describe('the map table on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('drops row numbers and pins the name while the rest scrolls sideways', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/dev/data')
    await page.getByRole('button', { name: 'Open table' }).click()
    const card = page.locator('[data-map-feature-card-panel="true"]')
    await expect(card.getByRole('columnheader', { name: 'Community' })).toBeVisible()
    await expect(card.getByRole('columnheader', { name: '#' })).toHaveCount(0)

    await card.getByRole('button', { name: 'Table options' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Object ID' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Global ID' }).click()
    await page.keyboard.press('Escape')
    await expect(card.getByRole('columnheader', { name: 'Global ID' })).toBeAttached()

    const widths = await headerWidths(card as ReturnType<typeof pane>)
    expect(widths.Community).toBeLessThan(200)
    const pinned = card.getByRole('columnheader', { name: 'Community' })
    const before = await pinned.boundingBox()
    await card.getByLabel('Data table pane').evaluate((element) => {
      element.scrollLeft = 200
    })
    await expect.poll(async () => (await pinned.boundingBox())?.x).toBe(before?.x)
  })
})

test.describe('pages that offer a table once something is open', () => {
  test.use({ viewport: { width: 1280, height: 860 } })

  test('Boundaries lists the regions of an added layer', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/dev/boundaries')
    await expect(page.getByRole('button', { name: 'Open table' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Add', exact: true }).click()
    await page.getByRole('button', { name: /^BCER admin zones/ }).click()
    await page.getByRole('button', { name: /Done/ }).click()
    await page.getByRole('button', { name: 'Open table' }).click()
    const row = pane(page).getByRole('row').nth(1)
    await row.waitFor()
    await row.click()
    await expect(pane(page).locator('[role="row"][aria-selected="true"]')).toHaveCount(1)
  })

  test('Dev View lists the catalogue once a map is open', async ({ page }) => {
    await stubBasemap(page)
    const record = (id: string, west: number) => ({
      id,
      title: `Map ${id}`,
      bounds: [west, 53, west + 1, 54],
      assets: [{ tiles: ['https://maps.example.test/{z}/{x}/{y}.png'], bounds: [west, 53, west + 1, 54] }],
    })
    await page.route('https://maps.example.test/**', (route) =>
      route.request().url().endsWith('catalog.json')
        ? route.fulfill({ json: { schema: 'raster-catalog-v1', items: [record('a', -124), record('b', -122)] } })
        : route.fulfill({ status: 404 }),
    )
    await page.goto('/dev/view#catalog=https%3A%2F%2Fmaps.example.test%2Fcatalog.json&view=map&map=a')
    await page.getByRole('button', { name: 'Open table' }).click()
    await expect(pane(page)).toContainText('2 rows')
    await pane(page).getByRole('row').nth(2).click()
    await expect(pane(page).locator('[role="row"][aria-selected="true"]')).toContainText('Map b')
    await pane(page).getByRole('button', { name: 'Table options' }).click()
    await page.getByRole('menuitemcheckbox', { name: 'Date', exact: true }).click()
    await page.getByRole('menuitem', { name: /Export to Word/ }).click()
    const word = page.getByRole('dialog', { name: 'Export to Word' })
    await expect(word.getByLabel('Heading for Date')).toHaveCount(0)
    await expect(word.getByLabel('Heading for Title')).toHaveValue('Source Title')
    await expect(word.getByLabel('Heading for Blank column')).toHaveValue('Select for presentation')
    await expect(page).toHaveURL(/#catalog=/)
  })
})

test.describe('the LiDAR workspace', () => {
  test.use({ viewport: { width: 1440, height: 900 } })

  test('lists the crowns the map draws', async ({ page }) => {
    await stubBasemap(page)
    await page.goto('/dev/lidar/trees/')
    await page.getByRole('button', { name: 'Open table' }).click({ timeout: 40_000 })
    const row = pane(page).getByRole('row').nth(1)
    await row.waitFor({ timeout: 20_000 })
    await row.click()
    await expect(pane(page).locator('[role="row"][aria-selected="true"]')).toHaveCount(1)
  })
})
