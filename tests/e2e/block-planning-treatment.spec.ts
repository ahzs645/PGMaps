import { test, expect, type Page } from '@playwright/test'
import { choose, expectSelected } from './styled-select'
import { openTeachingPlan } from './teaching-plan'

async function openStand(page: Page) {
  await page.getByTestId('block-planning-trend').waitFor({ timeout: 150_000 })
  await page.getByRole('tab', { name: 'Schedules' }).click()
  const section = page.getByTestId('stand-dynamics')
  await section.getByRole('button', { name: /^Stand dynamics/ }).click()
  return section
}

test('a linked treatment changes the effective patch year, follows schedule offsets and survives reopening', async ({
  page,
}) => {
  test.setTimeout(400_000)
  await page.setViewportSize({ width: 1440, height: 950 })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/block-planning?interface=guided', { waitUntil: 'commit' })
  await openTeachingPlan(page)

  const stand = await openStand(page)
  const edit = stand.getByRole('button', { name: 'Treatment package' })
  await edit.click()
  const dialog = page.getByRole('dialog', { name: 'Treatment package' })
  await dialog.getByRole('button', { name: 'Shelterwood', exact: true }).click()
  await expect(dialog).not.toContainText(/example|illustrative/i)
  await expect(dialog.getByRole('button', { name: 'Treatment settings' })).toBeVisible()
  await expect(dialog).toContainText('Patch year · 2056')
  await dialog.getByRole('button', { name: 'Save package' }).click()
  const timing = page.getByTestId('block-planning-timing')
  await expect(timing.getByLabel('Year Proposed cuts Block 1')).toHaveValue('2056')
  await expect(timing.getByLabel('Year Deferred 10 years cuts Block 1')).toHaveAttribute('placeholder', '2066')
  await expect(stand).toContainText('75.0')
  await edit.click()
  await dialog.getByRole('spinbutton', { name: 'First year' }).fill('2050')
  await expect(dialog).toContainText('All activities deferred')
  await dialog.getByRole('button', { name: 'Save package' }).click()
  await expect(stand).toContainText('All activities deferred')
  // The browser saves the plan after 400 ms. Wait for the actual stored year before navigation.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('pgmaps-block-planning')
          request.onsuccess = () => resolve(request.result)
          request.onerror = () => reject(request.error)
        })
        try {
          return await new Promise<number | null>((resolve, reject) => {
            const request = db.transaction('plans').objectStore('plans').get('current')
            request.onsuccess = () => resolve(request.result?.schedules?.[1]?.entries?.['block-1']?.year ?? null)
            request.onerror = () => reject(request.error)
          })
        } finally {
          db.close()
        }
      }),
    )
    .toBe(2080)
  await page.reload({ waitUntil: 'commit' })
  const reopened = await openStand(page)
  await expect(reopened).toContainText('All activities deferred')
  await expect(reopened).toContainText('2080')
})

test('stand curves move between the sidebar, saved workspace and phone without duplicating results', async ({
  page,
}) => {
  test.setTimeout(360_000)
  await page.setViewportSize({ width: 1440, height: 950 })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/block-planning?interface=guided', { waitUntil: 'commit' })
  await openTeachingPlan(page)

  const stand = await openStand(page)
  const tile = page.getByTestId('block-planning-stand')
  const age = { name: 'Age (years)', exact: true }
  await stand.getByRole('button', age).click()
  await stand.getByRole('button', { name: 'Show as tile' }).press('Enter')
  await expect(stand.getByTestId('xy-plot')).toHaveCount(0)
  await expect(tile.getByRole('button', age)).toHaveAttribute('aria-pressed', 'true')
  await expect(
    tile
      .getByRole('group', { name: /^Stand age by schedule/ })
      .locator('svg')
      .first(),
  ).toBeVisible()
  await expect(tile.getByRole('table', { name: 'Treatment timing by year' })).toBeVisible()
  await expect(page.getByTestId('block-planning-trend')).toBeVisible()

  await page.getByRole('tab', { name: 'Compare' }).click()
  await tile.getByRole('group', { name: 'Growth schedules' }).getByRole('button', { name: 'Deferred 10 years' }).click()
  await expectSelected(page.getByRole('combobox', { name: 'Schedule on the map' }), 'deferred')
  await choose(page.getByRole('combobox', { name: 'Year on the map' }), '2036')
  await expect(tile).toContainText('Deferred 10 years · 2036')
  await choose(page.getByRole('combobox', { name: 'Block planning layout' }), 'map-stand')
  await expect(page.getByTestId('block-planning-trend')).toBeHidden()
  await expect(page.getByTestId('block-planning-map')).toBeVisible()
  await expect(tile.getByRole('button', age)).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('tab', { name: 'Schedules' }).click()
  await stand.getByRole('button', { name: 'Show in sidebar' }).click()
  await expect(stand.getByRole('button', age)).toHaveAttribute('aria-pressed', 'true')
  await expect(tile).toHaveCount(0)
  await stand.getByRole('button', { name: 'Show as tile' }).click()
  await expect(tile.getByTestId('xy-plot')).toBeVisible()

  // The chosen workspace is restored even while Schedules is folded.
  await page.reload({ waitUntil: 'commit' })
  await expect(tile.getByTestId('xy-plot')).toBeVisible()
  await expect(page.getByTestId('block-planning-trend')).toBeHidden()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId('block-planning-steps').getByRole('tab', { name: 'Schedules' }).click()
  await stand.getByRole('button', { name: 'Show as tile' }).click()
  await expect(page.getByRole('tab', { name: 'Stand dynamics' })).toHaveAttribute('aria-selected', 'true')
  await tile.getByRole('button', age).click()
  await expect(tile.getByTestId('xy-plot')).toHaveAttribute('aria-label', /^Stand age by schedule/)
  await expect.poll(() => tile.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await page.getByRole('tab', { name: 'Map', exact: true }).click()
  await expect(tile).toHaveCount(0)
})

test('choose stand sections independently and save a graph or table workspace', async ({ page }) => {
  test.setTimeout(360_000)
  await page.setViewportSize({ width: 1440, height: 950 })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/block-planning?interface=guided', { waitUntil: 'commit' })
  await openTeachingPlan(page)
  await page.getByTestId('block-planning-trend').waitFor({ timeout: 150_000 })
  const layout = page.getByRole('combobox', { name: 'Block planning layout' })
  const view = page.getByRole('combobox', { name: 'Stand view', exact: true })
  const tile = page.getByTestId('block-planning-stand')
  const workspace = page.getByTestId('block-planning-workspace')
  const map = page.getByTestId('block-planning-map')
  await choose(layout, 'graphs')
  await expectSelected(view, 'graph')
  await expect(map).toBeHidden()
  await expect(workspace.getByRole('table')).toHaveCount(0)
  // The stand's curve, and a row of bars for each of the four patch sizes.
  await expect(workspace.getByTestId('xy-plot').filter({ visible: true })).toHaveCount(1)
  await expect(
    page.getByTestId('block-planning-trend').getByRole('img', { name: /over or under target|hectares/ }),
  ).toHaveCount(4)
  await tile.getByRole('button', { name: 'Age (years)', exact: true }).click()
  await choose(layout, 'tables')
  await expectSelected(view, 'tables')
  await expect(map).toBeHidden()
  await expect(workspace.getByTestId('xy-plot').filter({ visible: true })).toHaveCount(0)
  await expect(page.getByTestId('block-planning-table')).toBeVisible()
  const growth = tile.getByRole('table', { name: 'Stand age by year and schedule' })
  await expect(growth.locator('tbody tr')).toHaveCount(51)
  await expect(growth.locator('tbody tr').first().locator('td')).toHaveText(['70', '0', '70'])
  await expect(tile.getByRole('table')).toHaveCount(4)

  for (const [value, label] of [
    ['growth', 'Stand age by year and schedule'],
    ['timing', 'Treatment timing by year'],
    ['activities', 'Proposed activities'],
    ['history', 'Stand history'],
  ]) {
    await choose(view, value)
    await expect(tile.getByRole('table')).toHaveCount(1)
    await expect(tile.getByRole('table', { name: label })).toBeVisible()
  }
  await expect(layout).toContainText('edited')
  await page.getByRole('button', { name: 'Screen presets & panels' }).click()
  const name = page.getByTestId('block-planning-layouts-dialog').getByRole('textbox')
  await name.fill('History review')
  await name.press('Enter')
  await expect(layout).toContainText('History review')
  await choose(layout, 'tables')
  await expectSelected(view, 'tables')
  await choose(layout, { label: /History review/ })
  await expectSelected(view, 'history')
  await choose(layout, 'map-stand')
  await expectSelected(view, 'overview')
  await expect(map).toBeVisible()
  await choose(view, 'graph')
  await expect(tile.getByRole('table')).toHaveCount(0)
  await expect(map).toBeVisible()
})
