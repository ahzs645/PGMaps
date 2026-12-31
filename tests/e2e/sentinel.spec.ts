import { expectSelected } from './styled-select'
import { expect, test } from '@playwright/test'

// Keep the same Mercator camera for the two canvas hits. All observations are local.
test.use({ serviceWorkers: 'block', viewport: { width: 1390, height: 865 } })

test.beforeEach(async ({ page, baseURL }) => {
  const site = new URL(baseURL!).origin
  await page.route(
    (url) => url.origin !== site && ['https:', 'http:'].includes(url.protocol),
    (route) => route.abort(),
  )
})

test('maps saved Sentinel observations and sends the selected CanLaD cell to point lookup', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/dev/sentinel')
  await page.getByRole('button', { name: 'Soil', exact: true }).click()
  const canvas = page.locator('canvas.maplibregl-canvas')
  const field = page.getByLabel('Grid square')
  const scene = page.locator('aside [aria-live="polite"]')
  await expectSelected(field, 'C3')
  await page.getByRole('button', { name: /^Jul 2024/ }).click()
  await expect(scene).toContainText('2024-07-18 · Green')
  await expect(page.getByText('Grid signal · 2024-07')).toBeVisible()

  // Wait for a real hit on the rendered polygon, including on slow software WebGL.
  const position = { x: 460, y: 139 }
  await expect
    .poll(async () => {
      await canvas.hover({ position })
      return page.locator('.mapcn-tooltip').allTextContents()
    })
    .toEqual([expect.stringMatching(/^Sample A3 · /)])
  await canvas.click({ position })
  await expectSelected(field, 'A3')
  await expect(scene).toContainText('2024-07-18')
  for (const year of ['2022', '2021', '2023', '2024', '2025']) {
    await page.getByRole('button', { name: year, exact: true }).click()
    await expect(scene).toHaveText(new RegExp('^' + year + '-'))
    await expect(page.getByText('Grid cover · ' + year)).toBeVisible()
  }

  await page.getByRole('button', { name: 'Forest', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Wildfire · 2023')
  await page.getByRole('button', { name: 'Harvest and fire' }).click()
  await expectSelected(page.getByLabel('Forest sample'), 'overlap')
  await canvas.click({ position: { x: 620, y: 285 } })
  await expect(page.getByRole('status')).toContainText('Harvest / clearing · 2022')
  await page.getByRole('button', { name: 'Check selected cell' }).click()
  // The clicked cell is north of the original sample (53.642905).
  await expect(page.getByLabel('Latitude')).toHaveValue('53.649889')
  await expect(page.getByLabel('Longitude')).toHaveValue('-122.292286')
})

test('edits a saved area, checks both sources and clears the analysis', async ({ page }) => {
  test.setTimeout(60_000)
  const layers = new Set<string>()
  await page.route('https://openmaps.gov.bc.ca/**', (route) => {
    const params = new URL(route.request().url()).searchParams
    layers.add(params.get('typeNames') ?? '')
    return route.fulfill({ json: { type: 'FeatureCollection', features: [], numberMatched: 0 } })
  })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/dev/sentinel')
  await button('Fire area').click()
  await expect(page.getByText('29.44 ha', { exact: true })).toBeVisible()
  await expect(page.getByText(/89 of 317 cells mapped in 2023/)).toBeVisible()
  expect(layers.size).toBe(0)
  await button('Edit polygon').click()
  await button('Finish').click()
  await expect(page.getByText(/No matching record/)).toHaveCount(2)
  expect(layers.size).toBe(2)
  await expect(button('Check vegetation')).toBeVisible()
  await button('Clear polygon').click()
  await expect(button('Draw polygon')).toBeVisible()
  await expect(button('GeoJSON')).toHaveCount(0)
})
