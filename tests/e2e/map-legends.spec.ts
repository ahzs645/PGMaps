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
