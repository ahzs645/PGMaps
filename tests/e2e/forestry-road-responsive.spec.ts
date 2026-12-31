import { openWorkbench } from './road-workbench'
import { expect, test, type Page } from '@playwright/test'
import { choose } from './styled-select'
import { chartToggle } from './road-chart-toggles'

test.use({ serviceWorkers: 'block', viewport: { width: 1512, height: 982 }, actionTimeout: 15000 })
test.setTimeout(180000)

const viewports = [
  { width: 1920, height: 1080 },
  { width: 1512, height: 982 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
  { width: 1440, height: 650 },
  { width: 1366, height: 400 },
  { width: 1024, height: 768 },
  { width: 1024, height: 600 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
  { width: 844, height: 390 },
  { width: 844, height: 320 },
  { width: 667, height: 375 },
  { width: 320, height: 568 },
]

async function prepare(page: Page, attribution = 'Map attribution test') {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {
          attribution: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
            attribution,
          },
        },
        layers: [{ id: 'attribution', type: 'circle', source: 'attribution' }],
      },
    }),
  )
  await openWorkbench(page, '/dev/forestry/road-design?example=training')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true')
  return errors
}

/** Check actual geometry as well as scroll extents; clipped or oversized charts must fail. */
async function containment(page: Page) {
  return page.evaluate(() => {
    const issues: string[] = []
    const workspace = document.querySelector('[data-testid="road-workspace"]')!
    const main = document.getElementById('main-content')!
    const root = document.documentElement
    for (const [name, element] of [
      ['route', main],
      ['document', root],
    ] as const) {
      if (element.scrollHeight > element.clientHeight + 1)
        issues.push(`${name} vertical overflow ${element.scrollHeight - element.clientHeight}px`)
      if (element.scrollWidth > element.clientWidth + 1)
        issues.push(`${name} horizontal overflow ${element.scrollWidth - element.clientWidth}px`)
    }
    const inside = (name: string, element: Element, host: Element) => {
      const box = element.getBoundingClientRect()
      const bounds = host.getBoundingClientRect()
      if (box.width <= 0 || box.height <= 0) return
      if (
        box.left < bounds.left - 1 ||
        box.top < bounds.top - 1 ||
        box.right > bounds.right + 1 ||
        box.bottom > bounds.bottom + 1
      )
        issues.push(
          `${name} outside host: ${JSON.stringify({ x: box.x, y: box.y, w: box.width, h: box.height, hostX: bounds.x, hostY: bounds.y, hostW: bounds.width, hostH: bounds.height })}`,
        )
    }
    inside('workspace', workspace, main)
    const layout = document.querySelector('[data-testid="road-connected-layout"]')!
    inside('connected layout', layout, workspace)
    const station = document.querySelector('[data-testid="road-station-controller"]')!
    inside('station controls', station, workspace)
    const summary = workspace.querySelector('.metric-summary')!
    if (window.innerWidth < 768 && summary.getBoundingClientRect().height) {
      for (const [index, tile] of [...summary.children].entries()) {
        inside(`summary tile ${index + 1}`, tile, summary)
        for (const text of tile.querySelectorAll('dt, dd'))
          if (text.scrollWidth > text.clientWidth + 1) issues.push(`summary tile ${index + 1} text does not fit`)
      }
    }
    if (layout.getBoundingClientRect().bottom > station.getBoundingClientRect().top + 1)
      issues.push('connected layout overlaps station controls')
    for (const pane of document.querySelectorAll(
      '[data-pane="plan"], [data-pane="profile"], [data-pane="detail"], [data-pane="data"]',
    )) {
      if (!pane.getBoundingClientRect().width || !pane.getBoundingClientRect().height) continue
      const id = pane.getAttribute('data-pane')!
      inside(id, pane, layout)
      const panel = pane.querySelector('section[aria-label]')
      if (panel) inside(`${id} panel`, panel, pane)
      for (const chart of pane.querySelectorAll(
        'svg[data-testid], canvas.maplibregl-canvas, [data-testid="road-terrain-preview"] svg[role="group"]',
      ))
        inside(`${id} chart/canvas`, chart, panel ?? pane)
    }
    return issues
  })
}

async function expectContained(page: Page) {
  await expect
    .poll(() => containment(page), { message: 'road panes fit their workspace without page scrolling' })
    .toEqual([])
}

test('road panes adapt across desktop, short, tablet and phone viewports without page scrolling or losing map/station state', async ({
  page,
}, info) => {
  const errors = await prepare(page)
  const canvas = page.locator('[data-testid="road-plan-view"] canvas.maplibregl-canvas')
  const originalCanvas = await canvas.elementHandle()
  const controls = page.locator('aside[aria-label="Road design controls"]')
  const originalControls = await controls.elementHandle()
  const station = page.getByLabel('Selected station metres', { exact: true })
  await station.fill('200')
  await station.press('Tab')

  for (const viewport of viewports) {
    await test.step(`${viewport.width} × ${viewport.height}`, async () => {
      await page.setViewportSize(viewport)
      const focused = viewport.width < 1280 || viewport.height <= 620
      const paneTabs = page.getByRole('tablist', { name: 'Visible road pane', exact: true })
      if (focused) {
        await expect(paneTabs).toBeVisible()
        for (const [label, pane, chart] of [
          ['Plan', 'plan', 'road-active-map-station'],
          ['Profile', 'profile', 'road-profile-chart'],
          ['Detail', 'detail', 'road-section-chart'],
        ]) {
          await paneTabs.getByRole('tab', { name: label, exact: true }).click()
          await expect(page.getByTestId('road-connected-layout')).toHaveAttribute('data-focused-pane', pane)
          await expect(page.getByTestId(chart)).toBeVisible()
          if (pane !== 'plan') await expect(page.getByTestId(chart)).toHaveAttribute('data-station', '200')
          await expectContained(page)
        }
        await paneTabs.getByRole('tab', { name: 'Plan', exact: true }).click()
      } else {
        await expect(paneTabs).toHaveCount(0)
        await expect(canvas).toBeVisible()
        await expect(page.getByTestId('road-profile-chart')).toBeVisible()
        await expect(page.getByTestId('road-section-chart')).toBeVisible()
      }
      await expectContained(page)
      await expect(station).toHaveValue('200')
      await expect(page.getByTestId('road-active-map-station')).toHaveAttribute('data-chainage', '200')
      if (!focused) {
        await expect(page.getByTestId('road-profile-chart')).toHaveAttribute('data-station', '200')
        await expect(page.getByTestId('road-section-chart')).toHaveAttribute('data-station', '200')
      }
      expect(await canvas.evaluate((element, original) => element === original, originalCanvas)).toBe(true)
      expect(await controls.evaluate((element, original) => element === original, originalControls)).toBe(true)
      await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeInViewport()
      // The one-line header (a phone, or a short screen such as 1366 × 400) keeps Open in its More panel.
      if ((await page.getByTestId('road-workspace-header').getAttribute('data-one-line')) !== null) {
        await page.getByRole('button', { name: 'More workspace commands', exact: true }).click()
        const open = page
          .getByRole('dialog', { name: 'More workspace commands' })
          .getByRole('button', { name: 'Open project file', exact: true })
        await open.scrollIntoViewIfNeeded()
        await expect(open).toBeInViewport()
        await page.keyboard.press('Escape')
      } else await expect(page.getByRole('button', { name: 'Open', exact: true })).toBeInViewport()
      await page.screenshot({ path: info.outputPath(`workspace-${viewport.width}x${viewport.height}.png`) })
    })
  }
  expect(errors).toEqual([])
})

test.describe('phone navigation bars', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  test('keeps both bars on one row and reaches playback, jumps and project actions through overflow', async ({
    page,
  }) => {
    const errors = await prepare(page)
    const header = page.getByTestId('road-workspace-header')
    const controller = page.getByTestId('road-station-controller')
    const station = page.getByLabel('Selected station metres', { exact: true })
    for (const width of [390, 375, 320]) {
      await page.setViewportSize({ width, height: 844 })
      for (const bar of [header, controller]) {
        await expect
          .poll(() =>
            bar.evaluate((element) => {
              const bounds = element.getBoundingClientRect()
              const controls = [...element.querySelectorAll('button, input')].filter((node) => {
                const box = node.getBoundingClientRect()
                return box.width && box.height
              })
              return (
                bounds.height <= 52 &&
                bounds.right <= window.innerWidth &&
                controls.every((node) => {
                  const box = node.getBoundingClientRect()
                  return (
                    box.top >= bounds.top &&
                    box.bottom <= bounds.bottom &&
                    box.left >= bounds.left &&
                    box.right <= bounds.right
                  )
                })
              )
            }),
          )
          .toBe(true)
      }
      await station.fill('200.5')
      await station.press('Enter')
      await expect(station).toHaveValue('200.5')
      await expect(page.getByTestId('road-active-map-station')).toHaveAttribute('data-chainage', '200.5')
      await controller.getByRole('button', { name: 'Next road station', exact: true }).tap()
      await expect(station).not.toHaveValue('200.5')
      await controller.getByRole('button', { name: 'Previous road station', exact: true }).tap()
      await expect(station).toHaveValue('200')
      const slider = controller.getByRole('slider', { name: 'Linked road station' })
      const track = (await slider.boundingBox())!
      await slider.tap({ position: { x: track.width * 0.7, y: track.height / 2 } })
      await expect(station).not.toHaveValue('200')
      await expect(page.getByTestId('road-active-map-station')).toHaveAttribute(
        'data-chainage',
        await station.inputValue(),
      )
    }
    await controller.getByRole('button', { name: 'Station options', exact: true }).tap()
    const options = page.getByRole('menu', { name: 'Station options', exact: true })
    await expect(options).toContainText(' · Z ')
    await expect(options.getByRole('menuitem', { name: /station help/i })).toHaveCount(0)
    const previousJump = options.getByRole('menuitem', { name: 'Previous PVI', exact: true })
    const nextJump = options.getByRole('menuitem', { name: 'Next PVI', exact: true })
    await expect(previousJump).toBeVisible()
    await expect(nextJump).toBeVisible()
    await expect(previousJump).toHaveAttribute('aria-keyshortcuts', '[')
    await expect(nextJump).toHaveAttribute('aria-keyshortcuts', ']')
    const [previousBox, nextBox] = await Promise.all([previousJump.boundingBox(), nextJump.boundingBox()])
    expect(Math.abs(previousBox!.y - nextBox!.y)).toBeLessThan(1)
    const beforeJump = await station.inputValue()
    await nextJump.tap()
    await expect(station).not.toHaveValue(beforeJump)
    await controller.getByRole('button', { name: 'Station options', exact: true }).tap()
    await options.getByRole('menuitem', { name: 'Play station playback', exact: true }).tap()
    const before = await station.inputValue()
    await expect.poll(() => station.inputValue()).not.toBe(before)
    await controller.getByRole('button', { name: 'Station options', exact: true }).tap()
    await options.getByRole('menuitem', { name: 'Pause station playback', exact: true }).tap()
    await header.getByRole('button', { name: 'More workspace commands', exact: true }).tap()
    const more = page.getByRole('dialog', { name: 'More workspace commands', exact: true })
    await expect(more.getByRole('button', { name: 'Open project file', exact: true })).toBeVisible()
    await expect(more.getByRole('button', { name: 'Edit history and checkpoints', exact: true })).toBeVisible()
    await more.getByRole('button', { name: 'Project library', exact: true }).tap()
    await expect(page.getByTestId('road-projects-dialog')).toBeVisible()
    await expect(more).toBeHidden()
    expect(errors).toEqual([])
  })
})

test('short workspace keeps controls internally scrollable, reaches all engineering panes and expands charts in place', async ({
  page,
}, info) => {
  const errors = await prepare(page)
  await page.setViewportSize({ width: 844, height: 390 })
  await page.getByRole('button', { name: 'Show road summary', exact: true }).click()
  await expect(
    page.getByRole('button', { name: 'Show how the covered estimate is calculated', exact: true }),
  ).toBeVisible()
  await expectContained(page)
  await page.getByRole('button', { name: 'Hide road summary', exact: true }).click()
  await page.getByRole('button', { name: 'Show road controls', exact: true }).click()
  const controls = page.getByRole('complementary', { name: 'Road design controls', exact: true })
  await expect(controls).toBeVisible()
  const scroll = controls.locator('.overflow-y-auto').first()
  await expect.poll(() => scroll.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await scroll.evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await expect.poll(() => scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0)
  await expectContained(page)
  await page.getByRole('button', { name: 'Hide road controls', exact: true }).click()

  await page.getByRole('button', { name: 'Screen presets & panels', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Screen presets & panels', exact: true })
    .getByRole('button', { name: 'Plan · profile · section · data', exact: true })
    .click()
  const tabs = page.getByRole('tablist', { name: 'Visible road pane', exact: true })
  for (const label of ['Plan', 'Profile', 'Detail', 'Data']) {
    await tabs.getByRole('tab', { name: label, exact: true }).click()
    await expectContained(page)
  }
  await tabs.getByRole('tab', { name: 'Profile', exact: true }).click()
  const profile = page.getByRole('region', { name: 'Road profile · ground & formation', exact: true })
  // A short chart starts folded; the header toggle shows the details under it. A narrow panel lists
  // that toggle with the band toggles under one button.
  const { toggle: details, close } = await chartToggle(page, profile, 'Details below chart')
  await expect(details).toHaveAttribute('aria-pressed', 'false')
  await details.click()
  await expect(details).toHaveAttribute('aria-pressed', 'true')
  await expect(profile.locator('[data-chart-slot]')).toHaveAttribute('data-chart-view', 'both')
  await close()
  await expectContained(page)
  await profile.getByRole('button', { name: 'Fullscreen Road profile · ground & formation', exact: true }).click()
  await expect(profile).toHaveAttribute('data-fullscreen', 'true')
  await expect
    .poll(() =>
      profile.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        const chart = el.querySelector('[data-testid="road-profile-chart"]')!.getBoundingClientRect()
        return chart.top >= rect.top && chart.bottom <= rect.bottom + 1 && chart.right <= rect.right + 1
      }),
    )
    .toBe(true)
  await page.screenshot({ path: info.outputPath('short-profile-fullscreen.png') })
  await page.keyboard.press('Escape')
  await expect(profile).not.toHaveAttribute('data-fullscreen', 'true')
  await expectContained(page)

  await tabs.getByRole('tab', { name: 'Detail', exact: true }).click()
  await choose(page.getByRole('combobox', { name: 'Road detail view', exact: true }), { label: '3D' })
  await expect(page.getByTestId('road-terrain-preview').locator('svg[role="group"]')).toBeVisible()
  await expectContained(page)
  await page.screenshot({ path: info.outputPath('short-terrain-preview.png') })
  expect(errors).toEqual([])
})

test('map legend and scale stay bottom aligned and map buttons share the settings button size', async ({
  page,
}, info) => {
  const errors = await prepare(
    page,
    'CanElevation HRDEM relief (1–2 m source) · Open Government Licence – Canada | Terrain tiles (AWS Open Data · SRTM/CDEM) | ' +
      '<a href="https://example.org/licence">Map attribution test</a> ' +
      'X'.repeat(80),
  )
  const legend = page.getByTestId('road-terrain-legend').locator('.road-map-legend')
  const map = page.getByTestId('road-plan-view')
  for (const viewport of [
    { width: 1512, height: 982 },
    { width: 390, height: 844 },
    { width: 320, height: 568 },
    { width: 667, height: 375 },
  ]) {
    await page.setViewportSize(viewport)
    if (viewport.width < 1280)
      await page
        .getByRole('tablist', { name: 'Visible road pane', exact: true })
        .getByRole('tab', { name: 'Plan', exact: true })
        .click()
    await expect(legend).toBeVisible()
    const reference = (await map.getByRole('button', { name: 'Map display settings', exact: true }).boundingBox())!
    for (const name of ['Fit road alignments', 'Fit terrain coverage', 'Zoom in', 'Zoom out']) {
      const button = map.getByRole('button', { name, exact: true })
      await expect(button).toBeVisible()
      const box = (await button.boundingBox())!
      expect(box.width, `${name} width matches settings`).toBeCloseTo(reference.width, 0)
      expect(box.height, `${name} height matches settings`).toBeCloseTo(reference.height, 0)
    }
    for (const expanded of [false, true]) {
      if (expanded) await legend.getByRole('button', { name: 'Expand legend', exact: true }).click()
      await expect
        .poll(async () => {
          const bounds = (await map.boundingBox())!
          const panel = (await legend.boundingBox())!
          const scale = (await map.locator('[data-map-scale]').boundingBox())!
          const credits = (await map.locator('.maplibregl-ctrl-attrib').boundingBox())!
          // The scale stands on the map's bottom-left stack (the status bar), as all bottom-left chrome does.
          const stack = await map
            .locator('.geo-map')
            .evaluate(
              (el) => parseFloat(getComputedStyle(el).getPropertyValue('--map-bottom-left-controls-height')) || 0,
            )
          // A wide expanded legend can run out of room for the credits on the left.
          // It then clears both credits and scale. The collapsed legend always shares the credits' row.
          const beside = Math.abs(credits.x + credits.width + 8 - panel.x) <= 2
          const panelBottom = beside ? bounds.y + bounds.height : credits.y - stack
          return {
            bottom: (beside || expanded) && Math.abs(panelBottom - panel.y - panel.height - 8) <= 2,
            creditsBottom: Math.abs(bounds.y + bounds.height - credits.y - credits.height - 8) <= 2,
            right: Math.abs(bounds.x + bounds.width - panel.x - panel.width - 8) <= 2,
            scaleBottom: Math.abs(bounds.y + bounds.height - stack - scale.y - scale.height - 8) <= 2,
            scaleLeft: Math.abs(scale.x - bounds.x - 8) <= 2,
            within:
              panel.x >= bounds.x &&
              panel.y >= bounds.y &&
              panel.x + panel.width <= bounds.x + bounds.width + 1 &&
              panel.y + panel.height <= bounds.y + bounds.height + 1,
          }
        })
        .toEqual({ bottom: true, creditsBottom: true, right: true, scaleBottom: true, scaleLeft: true, within: true })
      await expectContained(page)
      await page.screenshot({
        path: info.outputPath(`legend-${viewport.width}x${viewport.height}-${expanded ? 'expanded' : 'collapsed'}.png`),
      })
    }
    await legend.getByRole('button', { name: 'Collapse legend', exact: true }).click()
    const control = map.locator('.maplibregl-ctrl-attrib')
    const button = control.locator('.maplibregl-ctrl-attrib-button')
    const credit = control.locator('.maplibregl-ctrl-attrib-inner')
    await expect(button).toBeVisible()
    await expect(credit).toBeHidden()
    await expect
      .poll(async () => {
        const panel = (await legend.boundingBox())!
        const box = (await control.boundingBox())!
        return Math.max(
          Math.abs(panel.x - box.x - box.width - 8),
          Math.abs(panel.y - box.y),
          Math.abs(panel.height - box.height),
        )
      })
      .toBeLessThanOrEqual(1)
    const folded = await button.boundingBox()
    await button.click()
    await expect(credit).toBeVisible()
    await expect(credit.getByRole('link', { name: 'Map attribution test' })).toHaveAttribute(
      'href',
      'https://example.org/licence',
    )
    expect(await button.boundingBox()).toEqual(folded)
    const bounds = (await map.boundingBox())!
    const box = (await credit.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(bounds.x)
    expect(box.y).toBeGreaterThanOrEqual(bounds.y)
    expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width)
    expect(box.y + box.height).toBeLessThanOrEqual(folded!.y)
    expect(box.width).toBeLessThanOrEqual(416)
    expect(await credit.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    expect(await credit.evaluate((node) => node.scrollHeight)).toBeGreaterThan(40)
    await map.screenshot({ path: info.outputPath(`credits-${viewport.width}x${viewport.height}.png`) })
    await button.press('Enter')
    await expect(credit).toBeHidden()
  }
  expect(errors).toEqual([])
})
