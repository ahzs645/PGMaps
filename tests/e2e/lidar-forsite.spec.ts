import { expect, test, type Page } from '@playwright/test'

test.use({
  serviceWorkers: 'block',
  contextOptions: { reducedMotion: 'reduce' },
  viewport: { width: 1430, height: 900 },
})
test.setTimeout(120_000)

test('a wheel over the Omineca gallery reaches the last example and the last slide', async ({ page }) => {
  await page.goto('/dev/lidar/forsite/?site=omineca')
  const gallery = page.locator('[aria-label="Forsite workshop"]')
  await expect(gallery).toBeVisible({ timeout: 60_000 })
  await page.mouse.move(500, 420)
  await page.mouse.wheel(0, 7000)
  await expect(gallery.getByRole('link', { name: /Biomass and carbon/ })).toBeInViewport()
  await page.mouse.wheel(0, -7000)
  await gallery.getByText('Slide index · 66').click()
  await page.mouse.move(500, 420)
  await page.mouse.wheel(0, 7000)
  await expect(gallery.locator('summary').last()).toBeInViewport()
})

// Use actual camera positions for clicking a specific peak and comparing maps
// while the mouse is down, without adding a test interface to the application.
async function positions(page: Page) {
  return page.locator('.maplibregl-map').evaluateAll((elements) => {
    type Map = import('maplibre-gl').Map
    type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    return elements.flatMap((container) => {
      const key = Object.keys(container).find((k) => k.startsWith('__reactFiber$'))
      if (!key) return []
      let fiber: Fiber | undefined = (container as unknown as Record<string, Fiber>)[key]
      for (; fiber; fiber = fiber.return)
        for (let hook = fiber.memoizedState; hook; hook = hook.next) {
          const value = hook.memoizedState
          const map =
            value && typeof value === 'object' && 'current' in value ? value.current : (value as Map | undefined)
          if (typeof map?.getLayer !== 'function' || !map.getLayer('comparison-output-tops')) continue
          const point = map.project([-122.806769, 52.992694])
          const hit = map.queryRenderedFeatures(point, { layers: ['comparison-output-tops'] })[0]?.properties?.id
          const { x, y } = container.getBoundingClientRect()
          return [{ x: x + point.x, y: y + point.y, hit, lng: map.getCenter().lng }]
        }
      return []
    })
  })
}

test('RP2007 opens its own details on the map and can be dismissed there', async ({ page }) => {
  await page.goto('/dev/lidar/forsite/?example=search&site=quesnel')
  await expect.poll(async () => (await positions(page))[0]?.hit, { timeout: 75_000 }).toBe('RP2007')
  const [point] = await positions(page)
  await page.mouse.click(point.x, point.y)
  const card = page.locator('.maplibregl-map').getByRole('region', { name: 'Selected crown' })
  await expect(card).toContainText('RP2007 · H024')
  await expect(card).toContainText('20.1 m · unverified')
  await expect(card).toContainText('13 supporting half-metre pixels')
  await expect(card).toContainText('27.9')
  await card.getByRole('button', { name: 'Clear selection' }).click()
  await expect(card).toHaveCount(0)
  await page.mouse.click(point.x, point.y)
  await expect(card).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
})

test('the profile trial changes the same corridor, survives reload and resets on the same site', async ({ page }) => {
  await page.goto('/dev/lidar/forsite/?example=profile&site=omineca')
  const controls = page.getByRole('group', { name: 'Scenario controls' }).first()
  const result = controls.locator('output')
  await expect(result).toContainText('6 m width', { timeout: 60_000 })
  const baseline = await result.textContent()
  await controls.getByRole('link', { name: 'Test a 10 m road width' }).click()
  await expect(result).toContainText('10 m width')
  await expect(page).toHaveURL(/site=omineca&variant=test/)
  await page.reload()
  await expect(result).toContainText('10 m width', { timeout: 50_000 })
  await controls.getByRole('button', { name: 'Reset scenario' }).click()
  await expect(result).toHaveText(baseline!, { timeout: 30_000 })
  await controls.getByRole('button', { name: 'Next' }).click()
  await expect(page).toHaveURL(/example=carbon&site=omineca/)
})

test('all Omineca drainage maps move before the drag is released', async ({ page }) => {
  await page.goto('/dev/lidar/forsite/?example=drainage&site=omineca')
  await expect.poll(async () => (await positions(page)).length, { timeout: 75_000 }).toBe(4)
  const before = await positions(page)
  const box = (await page.locator('.maplibregl-canvas').nth(1).boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  try {
    await page.mouse.move(x - 80, y + 40, { steps: 6 })
    await expect
      .poll(async () => {
        const maps = await positions(page)
        return (
          maps.length === 4 &&
          Math.abs(maps[1].lng - before[1].lng) > 0.0001 &&
          maps.every((m) => Math.abs(m.lng - maps[1].lng) < 1e-7)
        )
      })
      .toBe(true)
  } finally {
    await page.mouse.up()
  }
})
