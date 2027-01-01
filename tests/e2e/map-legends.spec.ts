import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'block', contextOptions: { reducedMotion: 'reduce' } })
test.setTimeout(90_000)

// Start with a narrow map and expand the legend before resizing. The desktop pass
// also exercises viewport-based widths inside panels that size to their map.
const routes = [
  '/explorer',
  '/misc?tab=walkability',
  '/misc?tab=walkability&walkabilityMode=community',
  '/dev/aqmap?wms=fireDanger&fireDangerLegend=tilted',
  '/dev/forestry/avast-volume',
  '/dev/lidar/forsite/?example=drainage&site=omineca&variant=test',
  '/monitoring',
  '/airquality',
  '/foodmap',
  '/pgdata?tab=parks',
  '/pgdata?tab=crime',
  '/bc-assessment',
  '/score-builder',
  '/density-lab',
  '/correlation-lab',
  '/projects/where-is-north-bc',
  '/projects/heat-shade-priority',
  '/projects/fallout',
  '/projects/msp',
  '/projects/echoscreen-climate-health',
  '/projects/climate-vulnerability',
  '/dev/early-learning',
  '/projects/wait-times',
  '/projects/wait-times?view=specialist',
  '/dev/interact',
  '/dev/interact/sewage',
  '/dev/indoor-maps',
  '/dev/outdoors',
  '/dev/ski-hills',
  '/dev/trace',
  '/dev/transit',
  '/dev/viewshed',
  '/dev/weather',
  '/dev/forestry/cciss-suitability',
  '/dev/forestry/cciss-suitability?period=2061_2080&statistic=MeanChange&render=tiles',
  '/dev/forestry/thlb-impact',
  '/dev/lidar/coverage/',
  '/dev/lidar/inventory/',
  ...[
    'canue',
    'census',
    'network',
    'ev',
    'icbc',
    'wars',
    'openLitterMap',
    'water',
    'flood',
    'drought',
    'bcer',
    'remediation',
    'heatShade',
  ].map((tab) => `/misc?tab=${tab}`),
]

test.beforeEach(async ({ page, baseURL }) => {
  // Keep basemap requests offline while allowing the app to serve its local data.
  await page.route('https://**', (route) => {
    const url = new URL(route.request().url())
    if (baseURL && url.origin === new URL(baseURL).origin) return route.continue()
    if (url.hostname === 'basemaps.cartocdn.com') {
      return route.fulfill({
        json: { version: 8, sources: {}, layers: [], glyphs: 'https://legend.invalid/{fontstack}/{range}.pbf' },
      })
    }
    return route.abort()
  })
})

async function checkLegend(page: Page, url: string, widths: number[]) {
  await page.setViewportSize({ width: widths[0], height: 820 })
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  const panel = page.locator('[data-map-legend-panel]:visible')
  await panel.getByRole('button', { name: 'Expand legend' }).press('Enter')
  for (const width of widths) {
    if (width !== widths[0]) await page.setViewportSize({ width, height: 820 })
    await expect(panel.getByRole('button', { name: 'Collapse legend' })).toBeVisible()
    // Check the panel, its scrolling body and nested scrolling lists. Checking the
    // page width misses these, and hiding a scrollbar would still fail the check.
    // The sidebar changes width at the desktop breakpoint. Chromium can briefly
    // expose the old 320px layout minus the 315px sidebar before the resized
    // map is painted. Retry the measurement as one operation. A panel that
    // stays collapsed to its padding or overflows once settled still fails.
    const measure = () =>
      panel.evaluate(async (root) => {
        await document.fonts.ready
        if (root.clientWidth < 48) return [{ element: 'legend panel', width: root.clientWidth }]
        return [root, ...root.querySelectorAll<HTMLElement>('*')]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth)
          .filter((el) => el === root || /auto|scroll/.test(getComputedStyle(el).overflow))
          .map((el) => ({ element: el.className, excess: el.scrollWidth - el.clientWidth }))
      })
    await expect.poll(measure, { message: `Legend at ${width}px`, timeout: 3000 }).toEqual([])
  }
}

for (const url of routes) {
  test(`legend fits without horizontal scrolling on ${url}`, async ({ page }) => {
    await checkLegend(page, url, [320, 926, 1280])
  })
}

test('Fire Danger matches the AQHI+ strip and keeps large band controls', async ({ page }) => {
  await checkLegend(page, '/dev/aqmap?wms=fireDanger', [320, 926, 1280])
  const panel = page.locator('[data-map-legend-panel]:visible')
  const stripHeight = (scale: string) =>
    panel.locator(`[data-legend-scale="${scale}"] > :first-child`).evaluate((strip) => strip.clientHeight)
  expect(await stripHeight('fire-danger')).toBe(await stripHeight('aqhi'))
  const extreme = panel.getByRole('button', { name: 'Fire Danger: Extreme' })
  expect(await extreme.evaluate((button) => button.clientHeight)).toBeGreaterThanOrEqual(44)
  await extreme.press('Enter')
  await expect(extreme).toHaveAttribute('aria-pressed', 'true')
  await expect(panel.locator('[aria-live="polite"]')).toHaveText('Extreme')
})

test.describe('narrow touch map', () => {
  test.use({ hasTouch: true, isMobile: true })
  test('sewage legend fits with touch-sized controls', async ({ page }) => {
    await checkLegend(page, '/dev/interact/sewage', [240])
  })
})

test('network legend divides the visible sections without a leading rule', async ({ page }) => {
  await checkLegend(page, '/misc?tab=network', [402, 1280])
  const groups = page.locator('[data-map-legend-panel] [data-legend-section]')
  await expect(groups.first()).toHaveCSS('border-top-width', '0px')
  await expect(groups.last()).toContainText('Cell sites')
  await expect(groups.last()).toHaveCSS('border-top-width', '1px')
})

test('the legend has the corner, with the credits beside it or, without room, under it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 820 })
  await page.goto('/pgdata?tab=crime', { waitUntil: 'domcontentloaded' })
  const panel = page.locator('[data-map-legend-panel]:visible')
  const credits = page.locator('.maplibregl-ctrl-attrib:visible')
  await expect(panel).toBeVisible()
  await expect(credits).toBeVisible()
  // The gap from the legend's bottom edge to the credits' (0 on one row), and the gap between their sides.
  const place = async () => {
    const legend = (await panel.boundingBox())!
    const button = (await credits.boundingBox())!
    return {
      sameRow: Math.abs(legend.y + legend.height - (button.y + button.height)) <= 1,
      gap: Math.round(legend.x - (button.x + button.width)),
    }
  }
  for (const width of [320, 390, 768, 1280, 1920]) {
    await page.setViewportSize({ width, height: 820 })
    await expect.poll(place, { message: `Folded at ${width}px` }).toEqual({ sameRow: true, gap: 8 })
  }
  // Open, it is as wide as its labels, not the width of the phone.
  await page.setViewportSize({ width: 390, height: 820 })
  await panel.getByRole('button', { name: 'Expand legend' }).press('Enter')
  await expect.poll(async () => Math.round((await panel.boundingBox())!.width)).toBe(192)
  await expect.poll(place).toEqual({ sameRow: true, gap: 8 })
  // The key press leaves a soft tint on the button, not the browser's dark box.
  const toggle = panel.getByRole('button', { name: 'Collapse legend' })
  await expect(toggle).toHaveCSS('outline-color', 'rgba(0, 0, 0, 0)')
  await expect(toggle).not.toHaveCSS('box-shadow', 'none')

  // Long labels leave no room beside it on a small phone: the credits go under it, uncovered.
  await page.setViewportSize({ width: 320, height: 820 })
  await page.goto('/dev/floodplains', { waitUntil: 'domcontentloaded' })
  await panel.getByRole('button', { name: 'Expand legend' }).press('Enter')
  await expect
    .poll(async () => {
      const legend = (await panel.boundingBox())!
      return (await credits.boundingBox())!.y >= legend.y + legend.height
    })
    .toBe(true)
})

test('the credits stay on the legend row as a page with its table open narrows to a phone', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 820 })
  await page.goto('/explorer', { waitUntil: 'domcontentloaded' })
  const panel = page.locator('[data-map-legend-panel]:visible')
  const credits = page.locator('.maplibregl-ctrl-attrib:visible')
  await expect(panel).toBeVisible()
  await page.getByRole('button', { name: /^Open table/ }).press('Enter')
  const apart = async () => {
    const legend = (await panel.boundingBox())!
    const button = (await credits.boundingBox())!
    return Math.round(legend.y + legend.height - (button.y + button.height))
  }
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 820 })
    await expect.poll(apart, { message: `At ${width}px`, timeout: 15_000 }).toBe(0)
  }
})

test('a legend with one group has one title', async ({ page }) => {
  await checkLegend(page, '/pgdata?tab=crime', [390])
  const panel = page.locator('[data-map-legend-panel]')
  await expect(panel).toContainText('Mischief')
  await expect(panel.getByText('Layers', { exact: true })).toHaveCount(0)
  await checkLegend(page, '/misc?tab=bcer', [390])
  await expect(panel.getByText('Well orientation', { exact: true })).toHaveCount(1)
})
