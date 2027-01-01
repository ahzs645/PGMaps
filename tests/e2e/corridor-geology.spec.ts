import { expect, test, type Page } from '@playwright/test'
import { encode } from 'fast-png'
import type { Map } from 'maplibre-gl'

declare global {
  interface Window {
    bedrockMap: Map
    bedrockSource: unknown
  }
}

test.use({
  serviceWorkers: 'block',
  contextOptions: { reducedMotion: 'reduce' },
  deviceScaleFactor: 0.5,
  viewport: { width: 1100, height: 720 },
})

async function ready(page: Page) {
  // The same MapLibre hook as scripts/map-loading/measure.mjs.
  await page.waitForFunction(
    () => {
      const container = document.querySelector('.maplibregl-map')
      if (!container) return false
      const key = Object.keys(container).find((k) => k.startsWith('__reactFiber$'))
      if (!key) return false
      type Hook = { memoizedState?: unknown; next?: Hook }
      type Fiber = { memoizedState?: Hook; return?: Fiber }
      let fiber: Fiber | undefined = (container as unknown as Record<string, Fiber>)[key]
      for (let n = 0; fiber && n < 100; fiber = fiber.return, n++) {
        for (let h = fiber.memoizedState, i = 0; h && i < 50; h = h.next, i++) {
          const item = h.memoizedState
          const map = (item && typeof item === 'object' && 'current' in item ? item.current : item) as Map | undefined
          if (typeof map?.getSource !== 'function' || typeof map?.isMoving !== 'function' || map.isMoving()) continue
          const source = map.getSource('resource-bedrock')
          if (source && map.isSourceLoaded('resource-bedrock') && map.isSourceLoaded('circle-shared-resource-sites')) {
            window.bedrockMap = map
            window.bedrockSource = source
            return true
          }
        }
      }
      return false
    },
    undefined,
    { timeout: 60_000 },
  )
}

async function tap(page: Page, at: [number, number]) {
  const position = await page.evaluate((at) => {
    const p = window.bedrockMap.project(at)
    return { x: p.x, y: p.y }
  }, at)
  await page.locator('canvas.maplibregl-canvas').click({ position })
}

test('inspect the BC bedrock surface, prioritise point queries and keep the grid while filtering or tilting', async ({
  page,
}) => {
  test.setTimeout(185_000)
  const flat = Buffer.from(
    encode({ width: 256, height: 256, channels: 3, data: new Uint8Array(256 * 256 * 3).fill(128) }),
  )
  await page.route('**/elevation-tiles-prod/terrarium/**', (route) =>
    route.fulfill({ contentType: 'image/png', body: flat }),
  )
  let reads = 0
  page.on('request', (request) => {
    if (request.resourceType() === 'fetch' && /\/bedrock(?:-[^/]+)?\.json$/.test(new URL(request.url()).pathname))
      reads++
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/corridor?view=mining', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText(/25 mines · 23 projects/)).toBeVisible({ timeout: 90_000 })
  expect(reads).toBe(0)
  await button('Bedrock').click()
  await expect(page.getByText('25 mine locations', { exact: true })).toBeVisible()
  const legend = page.getByRole('group', { name: 'Filter bedrock and mines by rock class' })
  await expect(legend.getByRole('button')).toHaveCount(5)
  await ready(page)
  expect(reads).toBe(1)
  expect(await page.evaluate(() => window.bedrockMap.getPaintProperty('resource-bedrock', 'raster-resampling'))).toBe(
    'nearest',
  )
  await tap(page, [-124.031, 55.118])
  await expect(page).toHaveURL(/feature=mount-milligan/)
  await expect(page.getByText(/Early Jurassic syenitic/)).toBeVisible()
  await expect(page.getByText(/cell centre is volcanic/)).toBeVisible()

  await button('Whole province').click()
  await page.evaluate(() => {
    window.bedrockMap.stop().jumpTo({ center: [-122.75, 53.905], bearing: 0, pitch: 0, zoom: 10 })
  })
  await tap(page, [-122.75, 53.905])
  await expect(page).toHaveURL(/feature=rock-/)
  await expect(page.getByRole('heading', { name: 'OlPicg' })).toBeVisible()
  await expect(page.getByText(/Oligocene to Pliocene conglomerate/)).toBeVisible()
  await legend.getByRole('button', { name: /^Sedimentary/ }).click()
  await expect(page.getByText('11 mine locations', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Bedrock sample' })).toHaveCount(0)
  await legend.getByRole('button', { name: 'Show all' }).click()
  await button('Read map centre').click()
  await expect(page.getByRole('heading', { name: 'OlPicg' })).toBeVisible()
  await button('3D terrain').click()
  await expect(button('3D terrain')).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => window.bedrockMap.getSource('resource-bedrock') === window.bedrockSource)).toBe(true)
  await button('Sites').click()
  await expect.poll(() => page.evaluate(() => !!window.bedrockMap.getSource('resource-bedrock'))).toBe(false)
  await button('Bedrock').click()
  await expect(button('Read map centre')).toBeEnabled()
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(legend).toBeVisible()
  expect(await legend.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  expect(reads).toBe(1)
})
