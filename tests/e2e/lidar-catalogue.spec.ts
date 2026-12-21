import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

/**
 * The LiDAR catalogue (STAC) page with images.a11s.one stubbed by the trimmed real answers the unit
 * tests read (`stacCatalogue.fixture.json`: a 2024 and a 2019 delivery and the Albers mosaic over
 * Prince George). Every card's "Show on the map" must mark that card and put its delivery's
 * footprints on the map, whether its file list was opened before or after, and a later camera move
 * must not undo the choice. A screenshot run once showed the 2019 card unchosen after its click: the
 * Vite dev server had reloaded every open tab (its dependency optimizer, "optimized dependencies
 * changed. reloading") right after the click, so the test also fails if the tab reloads.
 */
type Item = { collection?: string }
const fixture = JSON.parse(
  readFileSync(new URL('../../src/lib/lidar/stacCatalogue.fixture.json', import.meta.url), 'utf8'),
) as { elevation: Item[]; pointcloud: Item[]; uav: Item[] }
const ITEMS: Record<string, Item[]> = {
  'stac-elevation-bc': fixture.elevation,
  'stac-pointcloud-bc': fixture.pointcloud,
  'stac-imagery-uav-bc': fixture.uav,
}
const AREA = '-122.80,53.88,-122.70,53.95'
const DELIVERIES = ['093/093g/2024', '093/093g/2019', 'albers 2 m']

async function stub(page: Page) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route('https://images.a11s.one/**', (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as { collections?: string[] }
    const features = (body.collections ?? []).flatMap((collection) => ITEMS[collection] ?? [])
    return route.fulfill({
      contentType: 'application/geo+json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ type: 'FeatureCollection', features, links: [] }),
    })
  })
}

/** The deliveries the map's footprint sources mark as selected, and the camera's move count. */
async function mapState(page: Page) {
  return page.evaluate(() => {
    const container = document.querySelector('.maplibregl-map')
    if (!container) return null
    const key = Object.keys(container).find((k) => k.startsWith('__reactFiber$'))
    if (!key) return null
    type Map = import('maplibre-gl').Map
    type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    let fiber = (container as unknown as Record<string, Fiber>)[key]
    for (let d = 0; fiber && d < 200; d++, fiber = fiber.return!)
      for (let hook = fiber.memoizedState, n = 0; hook && n < 40; hook = hook.next, n++) {
        const value = hook.memoizedState
        const map =
          value && typeof value === 'object' && 'current' in value ? value.current : (value as Map | undefined)
        if (typeof map?.getLayer !== 'function' || !map.getStyle()) continue
        const selected = new Set<string>()
        for (const id of Object.keys(map.getStyle().sources)) {
          const data = (map.getSource(id)?.serialize() as { data?: unknown } | undefined)?.data as
            | { features?: { properties?: { delivery?: string; selected?: boolean } }[] }
            | undefined
          for (const f of data?.features ?? []) if (f.properties?.selected) selected.add(String(f.properties.delivery))
        }
        const w = window as unknown as { __catalogueMap?: Map }
        w.__catalogueMap = map
        return { selected: [...selected].sort() }
      }
    return null
  })
}

const card = (page: Page, delivery: string) => page.locator(`[data-delivery="${delivery}"]`)
const showButton = (page: Page, delivery: string) =>
  card(page, delivery).getByRole('button', { name: /^Shown? on the map$/ })

async function open(page: Page, phone: boolean) {
  await stub(page)
  await page.goto(`/dev/lidar/catalogue/?area=${AREA}`)
  await expect(page.getByText('3 deliveries: 4 elevation and 2 point-cloud records.')).toBeVisible({
    timeout: 60_000,
  })
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible()
  // On a phone the sidebar is a sheet folded to its peek (inert until opened); half open, its lower
  // part is below the screen, so open it fully.
  if (phone) {
    await page.getByRole('button', { name: 'Show panel' }).click()
    await page.getByLabel('Drag to resize sheet').press('End')
  }
  // The newest delivery is shown until another is chosen.
  await expect(showButton(page, DELIVERIES[0])).toHaveText('Shown on the map')
  await expect.poll(() => mapState(page)).toEqual({ selected: [DELIVERIES[0]] })
}

/** Chooses a delivery by a real click at the button's centre, checking nothing covers it. */
async function choose(page: Page, delivery: string) {
  const button = showButton(page, delivery)
  await button.scrollIntoViewIfNeeded()
  const box = (await button.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const hit = await page.evaluate(
    ([px, py]) => {
      const chain: string[] = []
      for (let n = document.elementFromPoint(px, py); n && chain.length < 5; n = n.parentElement)
        chain.push(
          `${n.tagName}${n.getAttribute('aria-label') ? `[${n.getAttribute('aria-label')}]` : ''} "${(n.textContent ?? '').slice(0, 30)}"`,
        )
      return chain.join(' < ')
    },
    [x, y],
  )
  expect(hit, `what is at the centre of ${delivery}'s button`).toMatch(/^(SVG|PATH|BUTTON)[^<]*"Shown? on the map/)
  await page.mouse.click(x, y)
}

async function expectShown(page: Page, delivery: string) {
  for (const other of DELIVERIES)
    await expect(showButton(page, other)).toHaveText(other === delivery ? 'Shown on the map' : 'Show on the map')
  await expect.poll(() => mapState(page)).toEqual({ selected: [delivery] })
}

for (const viewport of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 844 },
]) {
  test.describe(`LiDAR catalogue on a ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } })

    test('every card shows its own delivery on the map, its file list opened before or after', async ({ page }) => {
      test.setTimeout(120_000)
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      const reloads: string[] = []
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame()) reloads.push(frame.url())
      })
      await open(page, viewport.name === 'phone')
      const loads = reloads.length

      for (const [i, delivery] of [...DELIVERIES.slice(1), DELIVERIES[0]].entries()) {
        const files = card(page, delivery).getByText(/^Files \(/)
        // Alternate the order: file list first (as the 2019 screenshot was taken), then after.
        if (i % 2 === 0) await files.click()
        await choose(page, delivery)
        await expectShown(page, delivery)
        if (i % 2 === 1) await files.click()
        await expectShown(page, delivery)
      }

      // A camera move (a moveend) keeps the choice.
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            const map = (window as unknown as { __catalogueMap: import('maplibre-gl').Map }).__catalogueMap
            map.once('moveend', () => resolve())
            map.panBy([120, 80], { duration: 0 })
          }),
      )
      await expectShown(page, DELIVERIES[0])
      expect(reloads.length, 'the page reloaded during the test').toBe(loads)
      expect(errors).toEqual([])
    })
  })
}
