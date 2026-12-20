import { choose } from './styled-select'
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'

const example = 'tmp/dk045/DK045-plan.road.json'
test.use({ serviceWorkers: 'block', viewport: { width: 1512, height: 982 }, actionTimeout: 20000 })
test('DK045 plan reaches draw in MapLibre and appear in cost review', async ({ page }, testInfo) => {
  test.skip(!existsSync(example), 'Generate the local DK045 trial with scripts/watershed-atlas/dk045/check.ts')
  test.setTimeout(150000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/road-design?example=training&interface=workbench')
  await expect(page.getByTestId('road-map-ready')).toHaveAttribute('data-ready', 'true', { timeout: 45000 })
  await page.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByTestId('road-file-input').setInputFiles(example)
  await expect(page.getByLabel('Active road', { exact: true })).toContainText('DK1', { timeout: 30000 })
  await expect
    .poll(() => actualMap(page), { timeout: 30000 })
    .toMatchObject({ breaks: 2, red: 4, blue: 3, ncd: 4, drawn: true })
  await page.screenshot({ path: testInfo.outputPath('plan.png') })
  await page.getByRole('button', { name: 'Show how the covered estimate is calculated', exact: true }).click()
  const cost = page.getByRole('dialog', { name: 'Covered estimate', exact: true }).getByTestId('road-stream-screen')
  await cost.locator('summary').click()
  await expect(cost).toContainText('Source S6')
  await expect(cost).toContainText('RRZ 0 m · RMZ 20 m')
  await page.keyboard.press('Escape')
  await page
    .getByRole('tablist', { name: 'Road workflow', exact: true })
    .getByRole('tab', { name: 'Terrain', exact: true })
    .click()
  const register = page.getByTestId('reach-register')
  await register.locator('summary').click()
  await expect(register).toContainText('S1–S4 · 4')
  await expect(register).toContainText('S5–S6 · 3')
  await register.getByRole('button', { name: /Str 1.2-R2/ }).click()
  await choose(register.getByLabel('Community watershed'), 'inside')
  await expect(register).toContainText('Check fish or watershed status')
  const pending = page.waitForEvent('download')
  await register.getByRole('button', { name: 'Export riparian layers' }).click()
  const download = await pending
  const layers = JSON.parse(readFileSync(await download.path(), 'utf-8')) as GeoJSON.FeatureCollection
  expect(layers.features.find((f) => f.properties?.name === 'Str 1.2-R2')?.properties).toMatchObject({
    sourceClass: 'S6',
    communityWatershed: 'inside',
    rmzM: 20,
  })
  expect(errors).toEqual([])
})
async function actualMap(page: Page) {
  return page.evaluate(() => {
    const container = document.querySelector('[data-testid="road-plan-view"] .maplibregl-map')
    if (!container) return null
    const key = Object.keys(container).find((k) => k.startsWith('__reactFiber$'))
    if (!key) return null
    type Map = import('maplibre-gl').Map
    type Hook = { memoizedState?: { current?: Map } | Map; next?: Hook }
    type Fiber = { memoizedState?: Hook; return?: Fiber }
    let fiber = (container as unknown as Record<string, Fiber>)[key]
    for (let depth = 0; fiber && depth < 200; depth++, fiber = fiber.return!) {
      for (let h = fiber.memoizedState, n = 0; h && n < 40; h = h.next, n++) {
        const value = h.memoizedState
        const map =
          value && typeof value === 'object' && 'current' in value ? value.current : (value as Map | undefined)
        if (typeof map?.getTerrain !== 'function') continue
        const source = map.getSource('road-riparian')
        if (source?.type !== 'geojson') return null
        const items = (source.serialize().data as GeoJSON.FeatureCollection).features
        const count = (s: string) => items.filter((f) => f.properties?.symbol === s).length
        const drawn = ['S1–S4', 'S5–S6', 'management', 'reserve', 'break'].every((k) => {
          const layer = 'road-riparian-' + k
          return map.getLayer(layer) && map.queryRenderedFeatures({ layers: [layer] }).length > 0
        })
        return { breaks: count('break'), red: count('S1–S4'), blue: count('S5–S6'), ncd: count('drainage'), drawn }
      }
    }
    return null
  })
}
