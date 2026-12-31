import { expect, test } from '@playwright/test'

test.describe('Explorer Section', () => {
  test('loads and displays dataset toggles', async ({ page }) => {
    await page.goto('/explorer', { waitUntil: 'domcontentloaded' })

    // Should show explorer sidebar with dataset options
    await expect(page.getByRole('heading', { name: 'Datasets', exact: true })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /Property Crime/ })).toBeVisible()
  })

  test('fits the map tools and sidebar at a narrow desktop width', async ({ page }) => {
    await page.setViewportSize({ width: 926, height: 802 })
    await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const add = button('Add to map')
    const layers = button('Map layers and appearance')
    await expect(layers).toBeInViewport({ timeout: 15_000 })
    const zoom = (await button('Zoom out').boundingBox())!
    let bottom = zoom.y + zoom.height
    for (const tool of [add, layers]) {
      const box = (await tool.boundingBox())!
      expect(box.x).toBeCloseTo(zoom.x, 0)
      expect(box.width).toBe(zoom.width)
      expect(box.y).toBeGreaterThan(bottom)
      bottom = box.y + box.height
    }
    await add.click()
    await expect(page.getByRole('dialog', { name: 'Add to map' })).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(add).toBeFocused()

    const datasets = page.getByRole('group', { name: 'Dataset filters' }).getByRole('button')
    await expect(datasets.nth(4)).toBeInViewport({ ratio: 1 })
    await expect(datasets.nth(5)).not.toBeInViewport()
    const from = page.getByLabel('From date', { exact: true })
    const to = page.getByLabel('To date', { exact: true })
    for (const input of [from, to]) expect((await input.boundingBox())!.width).toBeGreaterThanOrEqual(128)
    await from.fill('2025-01-01')
    await to.fill('2025-03-31')
    await button('Clear dates').click()
    await expect(from).toHaveValue('')
    await expect(to).toHaveValue('')
    const description = page.getByText('Relevance ranks features')
    expect(await description.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
    for (const label of ['CSV', 'GeoJSON']) await expect(button('Export ' + label)).toHaveText(label)
  })

  test('Active Layers fits without horizontal scrolling in both detail modes', async ({ page }) => {
    await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
    const body = page.locator('[data-map-legend-panel] .overflow-y-auto')
    const overflow = () => body.evaluate((el) => el.scrollWidth - el.clientWidth)
    await expect(body).toContainText('Food Inspections')
    expect(await overflow()).toBe(0)
    await body.getByRole('button', { name: /Show all types/ }).press('Enter')
    await expect(body).toContainText('Point')
    expect(await overflow()).toBe(0)
  })

  test('heatmap toggle button is present', async ({ page }) => {
    await page.goto('/explorer', { waitUntil: 'domcontentloaded' })

    // Should show the heatmap toggle in the legend
    const heatmapBtn = page.getByRole('button', { name: /Heatmap/i })
    await expect(heatmapBtn).toBeVisible({ timeout: 15_000 })

    // Click to enable
    await heatmapBtn.click()
    await expect(page.getByText('Heatmap ON')).toBeVisible()

    // Click to disable
    await heatmapBtn.click()
    await expect(page.getByText('Heatmap ON')).toBeHidden()
  })
})
