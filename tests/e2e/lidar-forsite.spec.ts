import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'

test.use({
  serviceWorkers: 'block',
  contextOptions: { reducedMotion: 'reduce' },
  viewport: { width: 1430, height: 900 },
})
test.setTimeout(120_000)

test('a wheel over the Omineca gallery reaches the last example and the last slide', async ({ page }) => {
  await page.goto('/dev/lidar/forsite/?site=omineca')
  const gallery = page.locator('[aria-label="Forest inventory"]')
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
          return [
            {
              x: x + point.x,
              y: y + point.y,
              hit,
              lng: map.getCenter().lng,
              zoom: map.getZoom(),
              pitch: map.getPitch(),
            },
          ]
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

test('inventory actions keep one row, move into More in order and return on resize', async ({ page }) => {
  // Show the optional Save as action even in Chromium builds without a system picker.
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      value: async () => {
        document.body.dataset.saveRequested = 'true'
        throw new DOMException('Cancelled', 'AbortError')
      },
    })
  })
  await page.goto('/dev/lidar/forsite/?example=profile&site=omineca')
  const actions = page.getByRole('group', { name: 'Inventory actions' })
  const table = actions.getByRole('button', { name: 'Open table' })
  const save = actions.getByRole('button', { name: 'Save as…' })
  await expect(save).toBeVisible({ timeout: 60_000 })
  await expect(table).toHaveText('Table')
  const more = actions.getByRole('button', { name: 'More inventory actions' })
  const download = actions.getByRole('button', { name: 'Download results' })
  await expect(actions.getByRole('button')).toHaveCount(7)
  await expect(more).toHaveCount(0)
  await expect(table).toHaveCSS('height', '36px')
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect
      .poll(() =>
        actions.getByRole('button').evaluateAll((buttons) => {
          const boxes = buttons.map((button) => button.getBoundingClientRect())
          return boxes.length > 0 && boxes.every((box) => box.y === boxes[0].y && box.height === boxes[0].height)
        }),
      )
      .toBe(true)
    await expect(download).toBeVisible()
    if (width < 768) {
      await expect(more).toBeVisible()
      await expect(table).toHaveCSS('width', '44px')
      await expect(table).toHaveCSS('height', '44px')
      const site = page.getByRole('button', { name: 'Main menu' })
      await expect.poll(async () => (await table.boundingBox())!.x - (await site.boundingBox())!.x).toBe(0)
    }
    expect(await actions.evaluate((row) => row.scrollWidth <= row.clientWidth)).toBe(true)
  }
  await expect(table).toHaveText('')
  await expect(download).toHaveText('')
  await more.press('ArrowDown')
  const menu = page.getByRole('menu', { name: 'More inventory actions' })
  await expect(menu.getByRole('menuitem').first()).toBeFocused()
  await expect(menu.getByRole('menuitem', { name: 'Clear profile' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await more.click()
  await menu.getByRole('menuitem', { name: 'Save as…' }).click()
  await expect(page.locator('body')).toHaveAttribute('data-save-requested', 'true')
  await expect(menu).toBeHidden()
  await actions.getByRole('button', { name: 'Draw profile' }).click()
  await expect(actions.getByRole('button', { name: 'Finish line' })).toBeDisabled()
  await actions.getByRole('button', { name: 'Cancel' }).click()
  await page.setViewportSize({ width: 1430, height: 844 })
  await expect(save).toBeEnabled()
  await expect(table).toHaveText('Table')
  await expect(more).toHaveCount(0)
  await table.press('Enter')
  const pane = page.locator('[data-panel="data-table-panel"]')
  await expect(pane.getByRole('heading', { name: 'Inventory cells' })).toBeVisible()
  await pane.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(pane).toBeHidden()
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

test('inventory keys follow the visible layers and can move together to the sidebar', async ({ page }) => {
  await page.goto('/dev/lidar/forsite/?example=drainage&site=omineca')
  const panels = page.locator('[data-map-legend-panel]')
  await expect(panels).toHaveCount(2, { timeout: 75_000 })
  const drainage = panels.first()
  await expect(drainage).toContainText('≥ 100 m²')
  await expect(drainage).toContainText('Selected basin')
  await expect(page.getByText(/largest contributing area in this grid is 475 m²/)).toBeAttached()
  await expect(drainage).not.toContainText('≥ 50 m²')
  await expect(panels.last()).toContainText('Unknown')
  await page.getByText(/Smaller paths/).click()
  await expect(drainage).toContainText('≥ 50 m²')
  const placement = page.locator('[data-select-trigger][data-value="map"]')
  await choose(placement, 'sidebar')
  await expect(panels).toHaveCount(0)
  await expect(page.getByRole('list', { name: /D8 drainage/ })).toContainText('≥ 50 m²')
  await expect(page.getByRole('list', { name: /Slope/ })).toContainText('> 60')
  await choose(page.locator('[data-select-trigger][data-value="sidebar"]'), 'hidden')
  await expect(page.getByText('Selected basin', { exact: true })).toHaveCount(0)
  await choose(page.locator('[data-select-trigger][data-value="hidden"]'), 'map')
  await expect(panels).toHaveCount(2)
})

test.describe('linked tilt', () => {
  test.use({ contextOptions: { reducedMotion: 'no-preference' } })
  test('tilt keeps all four maps mounted, fits the near edge and preserves manual zoom', async ({ page }) => {
    await page.goto('/dev/lidar/forsite/?example=drainage&site=omineca')
    await expect.poll(async () => (await positions(page)).length, { timeout: 75_000 }).toBe(4)
    const original = await page.locator('.maplibregl-canvas').elementHandles()
    const initial = (await positions(page))[0].zoom
    const toggle = page.getByText('Tilt map', { exact: true })
    const pitch = (degrees: number) =>
      expect.poll(async () => (await positions(page)).filter((m) => Math.abs(m.pitch - degrees) < 0.01).length).toBe(4)
    await toggle.click()
    await pitch(50)
    expect((await positions(page))[0].zoom).toBeLessThan(initial)
    await toggle.click()
    await pitch(0)
    expect((await positions(page))[0].zoom).toBeCloseTo(initial, 2)
    await page.locator('.maplibregl-map').nth(1).getByRole('button', { name: 'Zoom in' }).click()
    await expect.poll(async () => (await positions(page))[0].zoom).toBeCloseTo(initial + 1, 2)
    await toggle.click()
    await pitch(50)
    for (const pos of await positions(page)) expect(pos.zoom).toBeCloseTo(initial + 1, 2)
    for (const el of original) expect(await el.evaluate((canvas) => canvas.isConnected)).toBe(true)
  })
})

test('drainage tools, scale and initial framing adapt to each comparison pane', async ({ page }) => {
  await page.setViewportSize({ width: 674, height: 880 })
  await page.goto('/dev/lidar/forsite/?example=drainage&site=omineca')
  await expect.poll(async () => (await positions(page)).length, { timeout: 75_000 }).toBe(4)
  const maps = page.locator('.maplibregl-map')
  const tools = maps.getByRole('button', { name: /Map tools/ })
  await expect(tools).toHaveCount(4)
  await expect(maps.locator('.maplibregl-compact-show')).toHaveCount(0)
  const drainage = maps.nth(1)
  const box = (await drainage.boundingBox())!
  const scale = (await drainage.locator('[aria-label^="Map scale"]').boundingBox())!
  expect(box.y + box.height - scale.y - scale.height).toBeLessThan(30)
  await tools.nth(1).click()
  await expect(page.getByText('Zoom in', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('D8 drainage · ≥ 100 m²')).toBeVisible()
  await page.getByText(/Smaller paths/).click()
  await expect(page.getByText('D8 drainage · ≥ 50 m²')).toBeVisible()
  const initial = (await positions(page))[1].zoom
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(async () => (await positions(page)).every((m) => m.zoom < initial - 0.4)).toBe(true)
  const legend = drainage.locator('[data-map-legend-panel]')
  await legend.getByRole('button', { name: 'Expand legend' }).click()
  await expect(legend).toContainText('≥ 50 m²')
  await drainage.getByLabel('Toggle attribution').click()
  await expect(legend).toBeHidden()
  await drainage.getByLabel('Toggle attribution').click()
  await expect(legend).toBeVisible()
  await legend.getByRole('button', { name: 'Collapse legend' }).click()
  const imagery = maps.last()
  const attribution = imagery.getByLabel('Toggle attribution')
  await attribution.click()
  await expect(imagery.locator('[data-pane-scale]')).toBeHidden()
  await attribution.click()
  await expect(imagery.locator('[data-pane-scale]')).toBeVisible()
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await tools.last().click()
    await page.getByText('Fullscreen', { exact: true }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
    await expect(tools.last()).toHaveCSS('width', '32px')
    await tools.last().click()
    await page.getByText('Exit fullscreen', { exact: true }).click()
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false)
    await expect(tools.last()).toHaveCSS('width', '28px')
  }
  await page.setViewportSize({ width: 1460, height: 960 })
  const zoomIn = maps.getByRole('button', { name: 'Zoom in' })
  await expect(zoomIn).toHaveCount(4)
  await expect(zoomIn.first()).toHaveCSS('width', '28px')
  const tab = (await page.getByRole('button', { name: 'Hide sidebar' }).boundingBox())!
  for (const label of [
    maps.first().getByTestId('map-status-bar'),
    page.getByText('Slope · %', { exact: true }).last(),
  ]) {
    await expect.poll(async () => (await label.boundingBox())?.x).toBeGreaterThan(tab.x + tab.width)
  }
  await expect.poll(async () => (await positions(page)).every((m) => m.zoom > initial + 0.2)).toBe(true)
  await zoomIn.nth(1).click()
  await expect.poll(async () => (await positions(page)).every((m) => m.zoom > initial + 1)).toBe(true)
  await page.setViewportSize({ width: 674, height: 880 })
  await expect(tools).toHaveCount(4)
  expect((await positions(page)).every((m) => m.zoom > initial + 1)).toBe(true)
  await page.setViewportSize({ width: 1460, height: 960 })
  await page.getByRole('link', { name: 'Focus on flow paths' }).click()
  await expect(zoomIn).toHaveCount(1)
  await expect(zoomIn).toHaveCSS('width', '32px')
})

test.describe('touch map controls', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the crown toolbar keeps file import and export reachable on a narrow screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    await page.goto('/dev/lidar/inventory/')
    const bar = page.getByRole('group', { name: 'Inventory actions' })
    const more = bar.getByRole('button', { name: 'More inventory actions' })
    await expect(more).toBeVisible({ timeout: 60_000 })
    await expect(page.locator('[aria-label="Tree inventory crown map"] .maplibregl-canvas').first()).toBeVisible()
    const table = bar.getByRole('button', { name: 'Open table' })
    await expect.poll(async () => (await more.boundingBox())!.y - (await table.boundingBox())!.y).toBe(0)
    await more.tap()
    const boundary = page.getByRole('menuitem', { name: 'Import boundary' })
    await expect(boundary).toBeVisible()
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), boundary.tap()])
    expect(await picker.element().getAttribute('aria-label')).toBe('Import inventory polygon')
    await picker.setFiles([])
    await bar.getByRole('button', { name: 'Export', exact: true }).tap()
    await expect(page.getByRole('menuitem', { name: 'Tree CSV' })).toBeVisible()
    await page.keyboard.press('Escape')
    await bar.getByRole('button', { name: 'Draw polygon' }).tap()
    await expect(bar.getByRole('button', { name: 'Finish polygon' })).toBeDisabled()
    await bar.getByRole('button', { name: 'Cancel drawing' }).tap()
  })

  test('comparison buttons shrink while their full touch targets stay usable', async ({ page }) => {
    const url = '/dev/lidar/forsite/?example=drainage&site=omineca'
    await page.goto(url)
    const maps = page.locator('.maplibregl-map')
    const tools = maps.getByRole('button', { name: /Map tools/ })
    await expect(tools).toHaveCount(4, { timeout: 75_000 })
    await expect(tools.first()).toHaveCSS('width', '32px')
    const button = (await tools.first().boundingBox())!
    // Inside the 44px target, outside the painted button.
    await page.touchscreen.tap(button.x - 5, button.y + button.height / 2)
    await expect(page.getByText('Zoom in', { exact: true })).toBeVisible()
    await page.keyboard.press('Escape')

    await page.setViewportSize({ width: 1460, height: 960 })
    await expect(maps.first().getByRole('button', { name: 'Zoom in' })).toHaveCSS('width', '32px')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(url + '&variant=test')
    await expect(page.getByRole('button', { name: 'Download results', exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(tools).toHaveCount(1, { timeout: 60_000 })
    await expect(tools).toHaveCSS('width', '36px')
    await page.setViewportSize({ width: 1024, height: 768 })
    const zoomIn = maps.getByRole('button', { name: 'Zoom in' })
    const zoomOut = maps.getByRole('button', { name: 'Zoom out' })
    await expect(zoomIn).toHaveCSS('width', '36px')
    const plus = (await zoomIn.boundingBox())!
    const minus = (await zoomOut.boundingBox())!
    const x = plus.x + plus.width / 2
    const y = (plus.y + plus.height + minus.y) / 2
    expect(minus.y - plus.y).toBeGreaterThanOrEqual(44)
    const initial = (await positions(page))[0].zoom
    await page.touchscreen.tap(x, y - 2)
    await expect.poll(async () => (await positions(page))[0].zoom).toBeGreaterThan(initial + 0.95)
    await page.touchscreen.tap(x, y + 2)
    await expect.poll(async () => (await positions(page))[0].zoom).toBeCloseTo(initial, 1)
  })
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
