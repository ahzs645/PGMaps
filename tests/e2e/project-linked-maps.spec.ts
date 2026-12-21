import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { choose } from './styled-select'

const route = '/projects/prince-george-census'
const title = 'Prince George Census Atlas'

test('former Dev atlas bookmarks open the Prince George project with its local indicators', async ({ page }) => {
  await page.goto('/dev')
  await expect(page.getByRole('heading', { name: 'Development Pages' })).toBeVisible()
  await expect(page.locator('a[href="/dev/atlas"]')).toHaveCount(0)
  await page.goto('/dev/atlas?datasets=acs-0%2Cacs-1#map')
  await expect(page).toHaveURL(route + '?datasets=acs-0%2Cacs-1#map')
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible()
  await expect(page.getByText('Prince George, BC · 2021 Census', { exact: true })).toBeVisible()
  await expect(page.getByTestId('laser')).toHaveCount(16)
  await expect(page.getByRole('button', { name: 'Focus Household income' })).toBeVisible()
  await expect(page.getByText(/Atlanta|ACS 2019/)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL('/dev')
})

test('Prince George switches the map and scale together without losing the pinned area', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto(route)
  const grid = page.locator('[data-testid^="card-"]')
  const scales = page.getByRole('img', { name: /colour scale from/ })
  await expect(scales).toHaveCount(16)
  const card = grid.first()
  const ramp = () =>
    scales
      .first()
      .locator('[style*="linear-gradient"]')
      .last()
      .evaluate((el) => (el as HTMLElement).style.backgroundImage)
  const pixels = () =>
    card
      .locator('canvas')
      .first()
      .evaluate((el) => (el as HTMLCanvasElement).toDataURL().slice(0, 512))
  const lightRamp = await ramp()
  const lightMap = await pixels()
  await card.click()
  await expect(page.getByRole('button', { name: 'Unpin selection' })).toBeVisible()
  const location = page.getByTestId('location')
  const pinned = await location.innerText()
  const labels = await scales.first().getAttribute('aria-label')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect.poll(ramp).not.toBe(lightRamp)
  await expect.poll(pixels).not.toBe(lightMap)
  await expect(scales.first()).toHaveAttribute('aria-label', labels!)
  await expect(location).toHaveText(pinned)
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(ramp).toBe(lightRamp)
  await expect.poll(pixels).toBe(lightMap)
  await choose(page.locator('[data-select-trigger][data-value="map"]'), 'sidebar')
  await expect(grid.getByRole('img', { name: /colour scale from/ })).toHaveCount(0)
  await expect(scales).toHaveCount(16)
  await choose(page.locator('[data-select-trigger][data-value="sidebar"]'), 'hidden')
  await expect(scales).toHaveCount(0)
  await expect(location).toHaveText(pinned)
})

for (const mobile of [false, true]) {
  test.describe(mobile ? 'phone' : 'desktop', () => {
    test.use({ hasTouch: mobile, viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 } })

    test('each map has a readable, passive legend that matches its dataset preview', async ({ page }) => {
      if (mobile) await page.setViewportSize({ width: 320, height: 568 })
      await page.goto(route)
      const legends = page.getByRole('img', { name: /colour scale from/ })
      await expect(legends).toHaveCount(mobile ? 4 : 16)
      const zoom = page.getByRole('button', { name: 'Zoom in', exact: true })
      await expect(zoom).toHaveCSS('width', mobile ? '32px' : '28px')
      await expect(zoom).toBeInViewport()
      const income = page.getByRole('img', { name: 'Household income colour scale from $45,000 to $145,000' })
      await expect(income).toContainText('$45k')
      await expect(income).toContainText('$145k')
      const ramps = await legends.evaluateAll((items) =>
        items.map((item) => {
          const card = item.closest('[data-testid^="card-"]')!.getBoundingClientRect()
          const box = item.getBoundingClientRect()
          const bar = item.querySelector<HTMLElement>('[style*="linear-gradient"]')!
          const hitsMap = (x: number) =>
            document.elementFromPoint(x, box.y + box.height / 2)?.closest('[role="application"]')
          return {
            inside: box.left >= card.left && box.right <= card.right && box.bottom <= card.bottom,
            interactive: [box.left + 4, box.x + box.width / 2, box.right - 4].every(hitsMap),
            width: bar.clientWidth,
            ramp: bar.style.backgroundImage,
          }
        }),
      )
      expect(ramps.every((r) => r.inside && r.interactive && r.width > 0)).toBe(true)
      expect(new Set(ramps.map((r) => r.ramp)).size).toBe(ramps.length)
      const expand = page.getByRole('button', { name: 'Expand Household income' })
      await expect(expand).toHaveCSS('width', mobile ? '32px' : '28px')
      if (mobile) {
        const box = (await expand.boundingBox())!
        await page.touchscreen.tap(box.x - 5, box.y + box.height / 2)
      } else await expand.click()
      await expect(legends).toHaveCount(1)
      await expect(zoom).toHaveCSS('width', mobile ? '36px' : '32px')
      const expanded = income.locator('[style*="linear-gradient"]')
      expect(await expanded.evaluate((el) => el.clientWidth)).toBeGreaterThan(ramps[0].width)
      expect(await expanded.evaluate((el) => (el as HTMLElement).style.backgroundImage)).toBe(ramps[0].ramp)
      await page.getByRole('button', { name: 'Choose datasets' }).click()
      const preview = page.getByTestId('dataset-income').locator('[style*="linear-gradient"]')
      await expect(preview).toBeVisible()
      expect(await preview.evaluate((el) => (el as HTMLElement).style.backgroundImage)).toBe(ramps[0].ramp)
    })

    test('linked maps share the Projects navigation, table and selection', async ({ page }) => {
      const problems: string[] = []
      page.on('pageerror', (error) => problems.push(error.message))
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const markers = page.getByTestId('laser')
      await page.goto('/projects')
      const entry = page.locator('[data-entry="project"]').filter({ hasText: title })
      await entry.getByRole('button', { name: /^Enter/ }).click()
      await expect(page).toHaveURL(route)
      await expect(markers).toHaveCount(mobile ? 4 : 16)
      if (!mobile) {
        await button('Toggle theme').click()
        await button('Focus Average age').click()
        await expect(markers).toHaveCount(1)
        await button('Return to grid').click()
      }
      await button('Choose datasets').click()
      await expect(page.getByTestId('dataset-population')).toBeDisabled()
      await button('Clear selection').click()
      await expect(button('Apply datasets')).toBeDisabled()
      for (const id of ['income', 'age', 'density']) await page.getByTestId('dataset-' + id).click()
      await button('Apply datasets').click()
      await expect(markers).toHaveCount(3)
      await button('Add dataset').click()
      await page.getByTestId('dataset-degree').click()
      await button('Apply datasets').click()
      await expect(page).toHaveURL(route + '?datasets=income%2Cage%2Cdensity%2Cdegree')
      await page.reload()
      await expect(markers).toHaveCount(4)
      await button('Open table').click()
      await expect(button('Sort by Average age')).toBeVisible()
      if (!mobile) {
        await button('Table options').click()
        const download = page.waitForEvent('download')
        await page.getByText('Download CSV (135 rows)').click()
        const csv = await readFile(await (await download).path(), 'utf8')
        expect(csv.trim().split(/\r?\n/)).toHaveLength(136)
        expect(csv.split('\n')[0]).toContain('Household income')
        expect(csv.split('\n')[0]).not.toContain('Public transit')
      }
      const area = mobile ? '59530018' : '59530050'
      if (mobile) {
        // The virtual table may open scrolled to the current selection.
        await button('Search table').click()
        await page.getByRole('textbox', { name: 'Search table' }).fill(area)
      }
      await page.getByText(area, { exact: true }).first().click()
      await expect(button('Unpin selection')).toBeAttached()
      await page
        .getByRole('button', { name: /^Close/ })
        .last()
        .click()
      await expect(button('Open table')).toBeVisible()
      await button('Unpin selection').click()
      await expect(page.getByTestId('location')).toContainText(area)
      const transforms = await markers.evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLElement).style.transform),
      )
      expect(new Set(transforms).size).toBe(1)
      if (mobile) await button('Show panel').tap()
      await button('All projects').click()
      await expect(page).toHaveURL('/projects')
      expect(problems).toEqual([])
    })
  })
}

test('invalid data can be retried and stale bookmarks restore the defaults', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const data = '**/linked-maps/prince-george.json.gz*'
  await page.route(data, (request) => request.fulfill({ json: {} }))
  await page.goto(route + '?datasets=unknown')
  await expect(page.getByText('Map data is unavailable.')).toBeVisible()
  await page.unroute(data)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByTestId('laser')).toHaveCount(16)
})
