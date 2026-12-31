import { expect, test, type Locator, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
})

const INTERFACE_IDS: Record<string, string> = {
  Ribbon: 'ribbon',
  'Guided map': 'guided',
  'Guided mode': 'workbench',
  Dashboard: 'dashboard',
}

// The designer opens straight into the interface a link names; there is no chooser in front of it.
async function openWorkspace(page: Page, name: string) {
  await page.goto(`/dev/forestry/road-design?interface=${INTERFACE_IDS[name]}&example=training`)
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
}

async function dragCorner(page: Page, button: Locator, dx: number, dy: number, touch: boolean) {
  const box = (await button.boundingBox())!
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const finish = { x: start.x + dx, y: start.y + dy }
  if (touch) {
    const input = await page.context().newCDPSession(page)
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    await input.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [finish] })
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await input.detach()
  } else {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(finish.x, finish.y, { steps: 8 })
    await page.mouse.up()
  }
}

test('a resized desktop plan keeps its scale, credits and expanded legend apart', async ({ page }, info) => {
  test.setTimeout(90000)
  await page.setViewportSize({ width: 1512, height: 982 })
  await openWorkspace(page, 'Ribbon')
  const map = page.getByTestId('road-plan-view')
  const grip = page.getByRole('button', { name: 'Resize plan panel', exact: true })
  const scale = map.locator('[data-map-scale]')
  const credits = map.locator('.maplibregl-ctrl-attrib')
  const button = credits.locator('.maplibregl-ctrl-attrib-button')
  const text = credits.locator('.maplibregl-ctrl-attrib-inner')
  const legend = map.locator('.road-map-legend')
  const initial = (await map.boundingBox())!
  await dragCorner(page, grip, 320 - initial.width, 240 - initial.height, false)
  await expect.poll(async () => Math.abs((await map.boundingBox())!.width - 320)).toBeLessThan(2)
  await legend.getByRole('button', { name: 'Expand legend' }).click()
  // Moving the credits to the right makes room for the readout, which in turn lifts the scale.
  await expect(map.locator('.pgmaps-map-status-ctrl')).toBeVisible()
  await expect
    .poll(async () => {
      const bar = (await scale.boundingBox())!
      const info = (await credits.boundingBox())!
      const panel = (await legend.boundingBox())!
      return bar.y < info.y && panel.y + panel.height + 8 <= bar.y && bar.x + bar.width < info.x
    })
    .toBe(true)
  await map.screenshot({ path: info.outputPath('resized-legend.png') })
  await legend.getByRole('button', { name: 'Collapse legend' }).click()
  await button.click()
  await expect(text).toBeVisible()
  const panel = (await map.boundingBox())!
  const box = (await text.boundingBox())!
  expect(box.x).toBeGreaterThan(panel.x)
  expect(box.x + box.width).toBeLessThan(panel.x + panel.width)
  expect(box.y + box.height).toBeLessThan((await scale.boundingBox())!.y)
  await button.click()
  await expect(text).toBeHidden()
})

for (const width of [1440, 390]) {
  test.describe(`Guided panels at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, hasTouch: width === 390 })
    test('drags, remembers and resets the guide and the live map', async ({ page }) => {
      await openWorkspace(page, 'Guided map')
      const isPhone = width === 390
      const workspace = page.getByTestId('road-workspace')
      const station = page.getByRole('spinbutton', { name: 'Selected station metres' })
      await station.fill('200')
      await station.press('Enter')
      const guideGrip = page.getByRole('button', { name: 'Resize road guide', exact: true })
      const planGrip = page.getByRole('button', { name: 'Resize plan panel', exact: true })
      const guide = guideGrip.locator('..')
      const plan = planGrip.locator('..')
      await expect(workspace).toHaveAttribute('data-panel-background', 'gray')
      const inset = (await guide.boundingBox())!.x
      expect(inset).toBeCloseTo(isPhone ? 15.6 : 24, 0)
      const initialGuide = (await guide.boundingBox())!
      await dragCorner(page, guideGrip, isPhone ? -40 : 60, isPhone ? 20 : -70, isPhone)
      const resizedGuide = (await guide.boundingBox())!
      expect(Math.abs(initialGuide.width - resizedGuide.width)).toBeGreaterThan(32)
      expect(Math.abs(initialGuide.height - resizedGuide.height)).toBeGreaterThan(15)
      const initialPlan = (await plan.boundingBox())!
      const canvas = page.getByTestId('road-plan-view').locator('canvas.maplibregl-canvas')
      const initialCanvas = (await canvas.boundingBox())!
      await dragCorner(page, planGrip, -50, -46, isPhone)
      await expect.poll(async () => (await canvas.boundingBox())!.width).toBeLessThan(initialCanvas.width - 40)
      const resizedPlan = (await plan.boundingBox())!
      expect(resizedPlan.height).toBeCloseTo(initialPlan.height - 46, 0)
      await expect(station).toHaveValue('200')
      await plan.getByRole('button', { name: /^Fullscreen Plan/ }).click()
      await expect(planGrip).toHaveCount(0)
      await page.getByRole('button', { name: /^Exit fullscreen Plan/ }).click()
      await expect(planGrip).toBeVisible()
      expect((await plan.boundingBox())!.width).toBeCloseTo(resizedPlan.width, 0)

      await openWorkspace(page, 'Guided map')
      expect((await guide.boundingBox())!.width).toBeCloseTo(resizedGuide.width, 0)
      expect((await plan.boundingBox())!.width).toBeCloseTo(resizedPlan.width, 0)
      const presets = page.getByRole('button', { name: 'Screen presets & panels', exact: true })
      await presets.click()
      await page.getByRole('textbox', { name: 'Name for the current layout' }).fill('Field inspection')
      await page.getByRole('button', { name: 'Save current layout', exact: true }).click()
      await expect(page.getByTestId('road-layouts-dialog')).toBeHidden()
      expect((await plan.boundingBox())!.width).toBeCloseTo(resizedPlan.width, 0)
      await planGrip.press('ArrowRight')
      expect((await plan.boundingBox())!.width).toBeCloseTo(resizedPlan.width + 16, 0)
      await planGrip.press('Enter')
      await guideGrip.dblclick()
      expect((await guide.boundingBox())!.width).toBeCloseTo(initialGuide.width, 0)
      await presets.click()
      await page.getByRole('button', { name: 'Linked overview', exact: true }).click()
      await expect(page.getByTestId('road-layouts-dialog')).toBeHidden()
      expect((await plan.boundingBox())!.width).toBeCloseTo(resizedPlan.width, 0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })
  })
}

test('the served layout controls margins and corner handles', async ({ page }) => {
  await page.setViewportSize({ width: 1108, height: 954 })
  await page.route('**/workspace-layouts.json', async (route) => {
    const layouts = await (await route.fetch()).json()
    const guided = layouts.find((layout: { id: string }) => layout.id === 'guided')
    guided.panelFrame = { background: 'gray', grayPercent: 30, inset: 32, gap: 20, resizeCorners: false }
    await route.fulfill({ json: layouts })
  })
  await openWorkspace(page, 'Guided map')
  await expect(page.getByTestId('road-workspace')).toHaveCSS('--workspace-panel-gray', '30%')
  await expect(page.getByTestId('road-workspace')).toHaveCSS('padding-left', '32px')
  await expect(page.getByRole('button', { name: 'Resize plan panel', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Resize road guide', exact: true })).toHaveCount(0)
})

for (const width of [1440, 390]) {
  test.describe(`Ribbon panels at ${width}px`, () => {
    const phone = width === 390
    test.use({ viewport: { width, height: 900 }, hasTouch: phone, contextOptions: { reducedMotion: 'reduce' } })

    test('the plan resize grip follows the panel corner and clears the map', async ({ page }) => {
      await openWorkspace(page, 'Ribbon')
      const map = page.getByTestId('road-plan-view')
      const grip = page.getByRole('button', { name: 'Resize plan panel', exact: true })
      const plan = grip.locator('..')
      for (const radius of [8, 24]) {
        await page.locator('html').evaluate((element, value) => {
          element.style.setProperty('--interface-radius', `${value}px`)
        }, radius)
        const panelBox = (await plan.boundingBox())!
        const mapBox = (await map.boundingBox())!
        const gripBox = (await grip.boundingBox())!
        const border = await plan.evaluate((element) => parseFloat(getComputedStyle(element).borderRightWidth))
        expect(gripBox.x + gripBox.width).toBeCloseTo(panelBox.x + panelBox.width - border, 0)
        expect(gripBox.y + gripBox.height).toBeCloseTo(panelBox.y + panelBox.height - border, 0)
        expect(gripBox.y).toBeGreaterThanOrEqual(mapBox.y + mapBox.height)
        const innerRadius = radius + 4 - border
        await expect(grip).toHaveCSS('border-bottom-right-radius', `${innerRadius}px`)
        expect(Math.min(gripBox.width, gripBox.height)).toBeGreaterThanOrEqual(innerRadius)
      }
      const initial = (await plan.boundingBox())!
      await dragCorner(page, grip, -45, -45, phone)
      const resized = (await plan.boundingBox())!
      expect(resized.width).toBeCloseTo(initial.width - 45, 0)
      expect(resized.height).toBeCloseTo(initial.height - 45, 0)
      await grip.press('Enter')
      expect((await plan.boundingBox())!.height).toBeCloseTo(initial.height, 0)
    })

    test('the Layers pane uses the same corner radius as the plan panel', async ({ page }) => {
      await openWorkspace(page, 'Ribbon')
      const plan = page.getByTestId('road-plan-view').locator('xpath=ancestor::section[1]')
      const ribbon = page.getByRole('region', { name: 'Command ribbon' })
      await ribbon.getByRole('tab', { name: 'View', exact: true }).click()
      await ribbon.getByRole('button', { name: 'Layers', exact: true }).click()
      const layers = page.getByRole(phone ? 'dialog' : 'complementary', { name: 'Layers', exact: true })
      const grip = layers.getByRole('button', { name: 'Resize settings panel', exact: true })
      const divider = page.getByRole('separator', { name: 'Resize road views and task panel', exact: true })
      if (phone) {
        await expect(divider).toHaveCount(0)
      } else {
        await expect(divider).toHaveAttribute('aria-orientation', 'vertical')
        const widthOfLayers = async () => (await layers.boundingBox())!.width
        const original = await widthOfLayers()
        const canvas = await page.locator('[data-testid="road-plan-view"] canvas.maplibregl-canvas').elementHandle()
        await dragCorner(page, divider, -56, 0, false)
        await expect.poll(widthOfLayers).toBeGreaterThan(original + 40)
        await divider.press('ArrowRight')
        const saved = await widthOfLayers()
        await expect.poll(widthOfLayers).toBeLessThan(original + 56)
        await layers.getByRole('button', { name: 'Close Layers' }).click()
        await expect(divider).toHaveCount(0)
        await ribbon.getByRole('button', { name: 'Layers', exact: true }).click()
        await expect.poll(async () => Math.round(await widthOfLayers())).toBe(Math.round(saved))
        await divider.dblclick()
        await expect.poll(async () => Math.round(await widthOfLayers())).toBe(Math.round(original))
        expect(
          await page
            .locator('[data-testid="road-plan-view"] canvas.maplibregl-canvas')
            .evaluate((node, old) => node === old, canvas),
        ).toBe(true)
      }
      for (const radius of [8, 20]) {
        await page.locator('html').evaluate((element, value) => {
          element.style.setProperty('--interface-radius', `${value}px`)
        }, radius)
        const panelRadius = await plan.evaluate((element) => getComputedStyle(element).borderTopLeftRadius)
        await expect(layers).toHaveCSS('border-top-left-radius', panelRadius)
        await expect(layers).toHaveCSS('border-top-right-radius', panelRadius)
        // A phone's bottom sheet has no corner to drag.
        if (phone) await expect(grip).toBeHidden()
        else await expect(grip).toHaveCSS('border-bottom-right-radius', `${parseFloat(panelRadius) - 2}px`)
      }
    })

    test('the settings pane remembers its dragged size and resets', async ({ page }) => {
      await openWorkspace(page, 'Ribbon')
      const workspace = page.getByTestId('road-workspace')
      await expect(workspace).toHaveAttribute('data-panel-background', 'gray')
      await expect(page.getByRole('button', { name: 'Resize plan panel', exact: true })).toBeVisible()
      const ribbon = page.getByRole('region', { name: 'Command ribbon' })
      await ribbon.getByRole('tab', { name: 'Engineering', exact: true }).click()
      const launcher = ribbon.getByRole('button', { name: 'Open Drainage settings', exact: true })
      await launcher.click()
      const pane = page.getByRole(phone ? 'dialog' : 'complementary', { name: 'Drainage settings' })
      const grip = pane.getByRole('button', { name: 'Resize settings panel' })
      if (phone) {
        // A phone opens the pane as a bottom sheet the screen's width, with no corner to drag.
        await expect(pane).toBeVisible()
        await expect(grip).toHaveCount(0)
        await expect
          .poll(async () => {
            const box = (await pane.boundingBox())!
            return [Math.round(box.x), Math.round(box.width), Math.round(box.y + box.height)]
          })
          .toEqual([0, width, 900])
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
        return
      }
      await expect(grip).toBeInViewport()
      const initial = (await pane.boundingBox())!
      await dragCorner(page, grip, -36, -56, phone)
      const resized = (await pane.boundingBox())!
      expect(resized.width).toBeCloseTo(initial.width - 36, 0)
      expect(resized.height).toBeCloseTo(initial.height - 56, 0)
      await pane.getByRole('button', { name: 'Close Drainage settings' }).click()
      await launcher.click()
      await expect(grip).toBeVisible()
      expect((await pane.boundingBox())!.width).toBeCloseTo(resized.width, 0)
      await grip.press('Enter')
      expect((await pane.boundingBox())!.height).toBeCloseTo(initial.height, 0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })
  })
}

test.describe('responsive task pane', () => {
  test.use({ viewport: { width: 820, height: 1024 }, hasTouch: true, contextOptions: { reducedMotion: 'reduce' } })

  test('timber volume switches between views beside settings and restores the tiles', async ({ page }) => {
    await page.goto('/dev/forestry/timber-volume?interface=ribbon')
    const bar = page.locator('.lp-ribbon')
    await bar.getByRole('tab', { name: 'Area', exact: true }).tap()
    await bar.getByRole('button', { name: 'All settings' }).tap()
    const panel = page.getByRole('complementary', { name: /Step 1 · Area/ })
    const tabs = page.getByRole('tablist', { name: 'Visible view' })
    const map = page.getByTestId('timber-volume-workspace').locator('.maplibregl-canvas')
    await expect(panel).toBeVisible()
    await expect(tabs).toBeVisible()
    await expect.poll(async () => (await map.boundingBox())?.width ?? 0).toBeGreaterThan(360)
    await tabs.getByRole('tab', { name: 'Estimates' }).tap()
    await expect(map).toBeHidden()
    await panel.getByRole('button', { name: 'Draw area', exact: true }).tap()
    await expect(map).toBeVisible()
    await expect(panel).toBeVisible()
    await tabs.getByRole('tab', { name: 'Estimates' }).tap()
    await panel.getByRole('button', { name: /^Close / }).tap()
    await expect(tabs).toBeHidden()
    await expect(map).toBeVisible()
  })

  test('Trace keeps the map when Layers docks again after a phone resize', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto('/dev/trace')
    const canvas = page.locator('.maplibregl-canvas')
    await expect(canvas).toBeVisible()
    await page.getByRole('button', { name: 'Layers', exact: true }).first().tap()
    const pane = page.getByRole('complementary', { name: 'Layers', exact: true })
    await expect(pane).toBeVisible()
    await page.setViewportSize({ width: 390, height: 844 })
    await expect(page.getByRole('dialog', { name: 'Layers', exact: true })).toBeVisible()
    await expect.poll(async () => (await canvas.boundingBox())!.width).toBeLessThan(390)
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(pane).toBeVisible()
    await expect.poll(async () => (await canvas.boundingBox())!.width).toBeGreaterThan(390)
    expect(errors).toEqual([])
  })

  test('a tablet keeps the map active and only a narrow workspace needs a sheet', async ({ page }) => {
    test.setTimeout(90_000)
    await openWorkspace(page, 'Ribbon')
    const ribbon = page.getByRole('region', { name: 'Command ribbon' })
    await ribbon.getByRole('tab', { name: 'Terrain', exact: true }).tap()
    const launcher = ribbon.getByRole('button', { name: 'All settings' })
    await launcher.tap()
    const title = { name: 'Terrain settings', exact: true }
    const pane = page.getByRole('complementary', title)
    const dialog = page.getByRole('dialog', title)
    const split = page.getByRole('separator', { name: 'Resize road views and task panel' })
    const views = page.locator('[data-pane="road-views"]')
    const backdrop = page.locator('.lp-task-backdrop')
    await expect(pane).toBeVisible()
    await expect(backdrop).toHaveCount(0)
    await expect(split).toBeVisible()
    const initial = (await pane.boundingBox())!
    expect(initial.width).toBeGreaterThanOrEqual(320)
    const map = (await page.getByTestId('road-plan-view').boundingBox())!
    expect(map.width).toBeGreaterThan(360)
    expect(map.x + map.width).toBeLessThanOrEqual(initial.x)
    expect(initial.y).toBe((await views.boundingBox())!.y)
    // The summary stays accessible from the plan while settings are open.
    await page.getByRole('button', { name: 'Show road summary', exact: true }).tap()
    await page.getByRole('button', { name: 'Hide road summary', exact: true }).tap()
    await expect(pane).toBeVisible()
    await split.press('ArrowLeft')
    await expect.poll(async () => Math.round((await pane.boundingBox())!.width)).toBe(Math.round(initial.width) + 16)

    // The same panel follows the available space without closing or covering a second copy.
    for (const width of [700, 390]) {
      await page.setViewportSize({ width, height: 844 })
      await expect(dialog).toBeVisible()
      await expect(split).toHaveCount(0)
      await expect(dialog.getByRole('button', { name: 'Resize settings panel' })).toHaveCount(0)
      await expect(backdrop).toHaveCSS('backdrop-filter', 'none')
      await expect
        .poll(async () => {
          const box = (await dialog.boundingBox())!
          return [
            Math.round(box.x + box.width),
            Math.round(box.y + box.height),
            Math.round(width === 700 ? box.y : box.x),
          ]
        })
        .toEqual([width, 844, 0])
    }
    // A saved divider position from the wider tablet must leave enough room for both sides.
    await page.setViewportSize({ width: 768, height: 1024 })
    await expect(pane).toBeVisible()
    await expect(dialog).toHaveCount(0)
    await expect(backdrop).toHaveCount(0)
    await expect.poll(async () => (await views.boundingBox())!.width).toBeGreaterThanOrEqual(400)
    await page.setViewportSize({ width: 820, height: 1024 })
    await expect.poll(async () => Math.round((await pane.boundingBox())!.width)).toBe(Math.round(initial.width) + 16)
    await pane.getByRole('button', { name: 'Close Terrain settings' }).press('Escape')
    await expect(pane).toHaveCount(0)
    await expect(launcher).toBeFocused()
  })
})

test('workbench controls and engineering views each have an independent corner', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await openWorkspace(page, 'Guided mode')
  await expect(page.getByTestId('road-workspace')).toHaveCSS('padding-left', '24px')
  const presets = page.getByRole('button', { name: 'Screen presets & panels', exact: true })
  await presets.click()
  await page.getByRole('button', { name: 'Plan · profile · section · data', exact: true }).click()
  await expect(page.getByTestId('road-layouts-dialog')).toBeHidden()
  const grip = (name: string) => page.getByRole('button', { name: `Resize ${name} panel`, exact: true })
  for (const name of ['plan', 'profile', 'detail', 'data', 'road controls']) {
    await expect(grip(name)).toBeInViewport()
  }
  const controls = page.getByRole('complementary', { name: 'Road design controls' })
  const initial = (await controls.boundingBox())!
  const map = page.getByTestId('road-plan-view')
  const mapWidth = (await map.boundingBox())!.width
  await dragCorner(page, grip('road controls'), -30, -40, false)
  const resized = (await controls.boundingBox())!
  expect(resized.width).toBeCloseTo(initial.width - 30, 0)
  expect(resized.height).toBeCloseTo(initial.height - 40, 0)
  expect((await map.boundingBox())!.width).toBeCloseTo(mapWidth, 0)
  await openWorkspace(page, 'Guided mode')
  expect((await controls.boundingBox())!.width).toBeCloseTo(resized.width, 0)
})
