import { expect, test } from '@playwright/test'

// LiDAR and the story import different deck.gl adapters. A full navigation between
// them creates a new WebGL runtime and conceals duplicate versions in the bundle.
const story = '/projects/where-is-north-bc'
const lidar = '/dev/lidar/forsite/?example=profile&site=quesnel'

for (const first of [lidar, story]) {
  test(`map renderers coexist in one tab starting with ${first}`, async ({ page }) => {
    test.setTimeout(120_000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error' && /luma\.gl|deck\.gl|multiple versions/i.test(message.text()))
        errors.push(message.text())
    })
    await page.route('https://basemaps.cartocdn.com/**', (route) =>
      route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
    )
    const ready = async (path: string) => {
      const marker =
        path === lidar
          ? page.getByRole('button', { name: 'Download results', exact: true })
          : page.getByRole('heading', { name: 'Where Does Northern B.C. Begin?' })
      await expect(marker).toBeVisible({ timeout: 45_000 })
      await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
    }
    await page.goto(first)
    await ready(first)
    const next = first === lidar ? story : lidar
    await page.evaluate((url) => {
      history.pushState({ ...history.state, idx: history.state.idx + 1, key: 'next-map' }, '', url)
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
    }, next)
    await ready(next)
    await page.goBack()
    await ready(first)
    expect(errors).toEqual([])
  })
}
