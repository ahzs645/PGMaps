import { test, expect } from '@playwright/test'
import { openTeachingPlan } from './teaching-plan'

test.use({ serviceWorkers: 'block' })
// The Forestry page would otherwise read the block's public records from the live services.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('pgmaps-forestry-lookups', 'off')))

test('a local history preview is additive, repeatable and independent of the reporting unit', async ({ page }) => {
  test.setTimeout(180_000)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const context = page.context()
  await context.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  const event = (x: number, properties: Record<string, unknown>) => ({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [x, 53.99],
          [x + 0.003, 53.99],
          [x + 0.003, 53.994],
          [x, 53.994],
          [x, 53.99],
        ],
      ],
    },
    properties,
  })
  let fail = true
  await context.route(/MapServer\/543\/query/, (route) =>
    route.fulfill({
      json: {
        type: 'FeatureCollection',
        features: [
          event(-122.79, { OBJECTID: 1, VCCB_SYSID: 11, HARVEST_START_YEAR_CALENDAR: 2019 }),
          event(-122.792, { OBJECTID: 2, VCCB_SYSID: 12, HARVEST_START_YEAR_CALENDAR: 2060 }),
          event(-121.83, { OBJECTID: 3, VCCB_SYSID: 13, HARVEST_START_YEAR_CALENDAR: 2020 }),
        ],
      },
    }),
  )
  await context.route(/PROT_HISTORICAL_FIRE_POLYS_SP/, (route) =>
    fail
      ? route.fulfill({ status: 503, body: 'Offline' })
      : route.fulfill({
          json: { type: 'FeatureCollection', features: [event(-122.74, { FIRE_NUMBER: 'Z99', FIRE_YEAR: 2017 })] },
        }),
  )
  await page.goto('/dev/forestry/')
  await button('Draw or import blocks').click({ timeout: 60_000 })
  await openTeachingPlan(page)
  await expect(page.getByTestId('block-planning-compare')).toContainText('Deferred 10 years', { timeout: 45_000 })
  await button('Block checks').click()
  await button('Find nearby disturbances').click()
  const list = page.getByRole('list', { name: 'Past disturbances' })
  const preview = page.getByRole('region', { name: 'Preview local disturbances' })
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await button('Preview nearby history').click()
  await expect(preview).toContainText('503')
  await expect(list.getByRole('listitem')).toHaveCount(2)
  fail = false
  await button('Preview nearby history').click()
  await expect(preview).toContainText('2 new · 0 already present · 1 undated')
  await expect(preview).toContainText('1 outside the search area')
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await button('Discard preview').click()
  await expect(list.getByRole('listitem')).toHaveCount(2)
  await button('Preview nearby history').click()
  await button('Add to baseline').click()
  await expect(list.getByRole('listitem')).toHaveCount(4)
  await expect(list).toContainText('Local read within 2 km')
  await button('Block checks').click()
  const hub = page.getByRole('region', { name: 'Block plan', exact: true })
  await expect(hub).toContainText('4 past disturbances')
  await page.reload()
  await expect(hub).toContainText('4 past disturbances')
  await button('Find nearby disturbances').click()
  await button('Preview nearby history').click()
  await expect(preview).toContainText('0 new · 2 already present')
  await expect(list.getByRole('listitem')).toHaveCount(4)
  await expect(button('Add to baseline')).toHaveCount(0)
  await button('Discard preview').click()
  await button('Block checks').click()
  await button('Block impact').click()
  await expect(page.getByTestId('impact-totals')).toContainText('83.22 ha → 116.07 ha')
})
