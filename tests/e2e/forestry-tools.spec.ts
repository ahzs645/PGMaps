import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block' })

test('forestry links distinguish PGMaps tools from provincial resources', async ({ page }) => {
  const tsl = 'https://www2.gov.bc.ca/gov/content/industry/forestry/bc-timber-sales/tsl'
  await page.goto('/dev')
  await expect(page.getByRole('link', { name: /^Timber Sale Licences/ })).toHaveAttribute('href', tsl)
  await expect(page.getByRole('link', { name: 'BC Timber Sales' })).toHaveAttribute(
    'href',
    '/dev/forestry/timber-sales',
  )
  const districtLink = '/misc?tab=boundaries&source=nrAdmin&level=nrDistrict'
  await expect(page.getByRole('link', { name: 'Forest district map' })).toHaveAttribute('href', districtLink)
  await page.getByRole('link', { name: 'Open Forestry tools' }).click()
  // The hub holds the plan alone. Every tool is one press away, on its own page.
  await expect(page.getByRole('link', { name: 'Open BC Timber Sales' })).toHaveCount(0)
  await page.getByRole('link', { name: 'All tools', exact: true }).click()
  await expect(page).toHaveURL(/\/dev\/forestry\/tools$/)
  const title = page.getByRole('heading', { level: 1, name: 'All tools' })
  const back = page.getByRole('link', { name: 'Back to Forestry tools' })
  // An arrow alone, left of the heading.
  await expect(back).toHaveText('')
  expect((await back.boundingBox())!.x).toBeLessThan((await title.boundingBox())!.x)
  await expect(page.getByRole('link', { name: 'Open Forest district map' })).toHaveAttribute('href', districtLink)
  await expect(page.getByRole('link', { name: 'Open BC Timber Sales' })).toHaveAttribute(
    'href',
    '/dev/forestry/timber-sales',
  )
  await expect(page.getByRole('link', { name: 'Open CCISS suitability' })).toHaveAttribute(
    'href',
    '/dev/forestry/cciss-suitability',
  )

  for (const [name, href] of [
    [/^CCISS Shiny app/, 'https://thebeczone.ca/shiny/cciss/'],
    [/^Sales schedule map/, 'https://governmentofbc.maps.arcgis.com/apps/dashboards/dcb7f87d8f45434bb1801e00b6256e1e'],
  ] as const) {
    const link = page.getByRole('link', { name })
    await expect(link).toHaveAttribute('href', href)
    await expect(link).toHaveAttribute('target', '_blank')
    await link.click({ trial: true })
  }
})

test('the forest district shortcut maps B.C. districts and preserves edits in shared links', async ({ page }) => {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/tools')
  await page.getByRole('link', { name: 'Open Forest district map' }).click()
  await expect(page.getByText('Natural Resource admin · NR District · 23')).toBeVisible()
  const filter = page.getByPlaceholder('Filter selected layers')
  await filter.fill('DPG')
  await expect(page.getByRole('button', { name: /^Prince George Natural Resource District/ })).toBeVisible()

  // Hit the filtered polygon on the map after the camera fits the district.
  await expect(async () => {
    await page.locator('canvas.maplibregl-canvas').hover()
    await expect(page.locator('.maplibregl-popup')).toContainText('Prince George Natural Resource District', {
      timeout: 500,
    })
  }).toPass({ timeout: 12_000 })

  const shared = new URL(page.url())
  expect(shared.searchParams.get('s')).toBeTruthy()
  shared.searchParams.set('source', 'nrAdmin')
  shared.searchParams.set('level', 'nrRegion')
  await page.goto(shared.href)
  await expect(filter).toHaveValue('DPG')
  await expect(page.getByText('Natural Resource admin · NR District · 1', { exact: true })).toBeVisible()
})
