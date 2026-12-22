import { expect, test } from '@playwright/test'

test('history keeps the events separate and withholds a later inventory', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1440, height: 1000 })
  const asked = new Set<string>()
  await page.route('https://openmaps.gov.bc.ca/geo/pub/wfs*', async (route) => {
    const body = new URLSearchParams(route.request().postData() ?? new URL(route.request().url()).search)
    const layer = body.get('typeNames') ?? ''
    asked.add(layer)
    const features =
      layer.includes('PMBC_PARCEL_FABRIC') && !Number(body.get('startIndex'))
        ? ['2022-01-01', '2025-01-01'].map((date, i) => ({
            type: 'Feature',
            properties: {
              PARCEL_FABRIC_POLY_ID: i + 1,
              PID_FORMATTED: 'Test-' + i,
              PARCEL_START_DATE: date,
              OWNER_TYPE: 'Private',
              PARCEL_STATUS: 'Active',
            },
            geometry: {
              type: 'Polygon',
              coordinates: [
                [
                  [-122.78, 53.985],
                  [-122.75, 53.985],
                  [-122.75, 54],
                  [-122.78, 54],
                  [-122.78, 53.985],
                ],
              ],
            },
          }))
        : []
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ type: 'FeatureCollection', features }),
    })
  })
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await page.getByRole('tab', { name: 'Review', exact: true }).click()
  await page.getByTestId('history-open').click()
  const dialog = page.getByTestId('history-dialog')
  const button = (name: string) => dialog.getByRole('button', { name, exact: true })
  const event = (id: string) => dialog.locator(`[data-phase="${id}"]`)
  await event('approval').click()
  await dialog.getByLabel('Approval date').fill('2024-07-26')
  await dialog.getByLabel('Record reference').fill('Test decision')
  await button('Add date').click()
  await expect(button('Cutblock size')).toBeVisible()
  await expect(dialog).toContainText('Selected releases cover this date')
  const map = dialog.getByRole('button', { name: /^Map evidence/ })
  await expect(map).toHaveAttribute('aria-expanded', 'false')
  await map.click()
  await expect(map).toHaveAttribute('aria-expanded', 'true')
  await button('Read map evidence').click()
  const results = dialog.getByTestId('history-map-results')
  await expect(results).toContainText('Records starting after this date excluded · 1')
  await expect(results).toContainText('Test-0')
  await expect(results).not.toContainText('Test-1')
  expect([...asked].some((layer) => layer.includes('MTA_ACQUIRED_TENURE'))).toBe(true)
  await map.click()
  await button('Landscape').click()
  const archive = dialog.getByTestId('landscape-archive')
  await expect(archive).toContainText('2022 map estimate')
  await expect(archive).toContainText('Parcels and tree farm licences')
  await expect(archive).toContainText('ParcelMap BC · 2023-08-21')
  await expect(archive).toContainText('No burn severity map available by this event')
  await expect(archive).not.toContainText('2024-10-30')
  await button('With disturbance').click()
  await expect(archive).toContainText('added across this unit')
  await expect(button('With disturbance')).toHaveAttribute('aria-pressed', 'true')
  await button('Harvest only').click()
  await expect(archive).not.toContainText('added across this unit')
  await expect(archive).not.toContainText('2024-12-17')
  await expect(archive).toContainText('The mapped reporting unit differs')
  await expect(archive).toContainText('Moist Interior - Plateau')
  await button('Add map reference').click()
  const available = dialog.getByLabel('Footprint available on')
  await available.fill('2024-07-27')
  await dialog.getByLabel('Map and revision for this shape').fill('Test map version 2')
  await button('Save map reference').click()
  await expect(available).toBeVisible()
  await available.fill('2024-07-25')
  await button('Save map reference').click()
  await expect(archive).toContainText('Test map version 2')
  await button('Add snapshot').click()
  await dialog.getByLabel('Observed on').fill('2024-05-01')
  await dialog.getByLabel('First available').fill('2024-06-01')
  await dialog.getByLabel('Source and version').fill('Example patch analysis')
  await dialog.getByLabel('Analysis method').fill('Whole patches')
  for (const [i, value] of ['20', '10', '30', '40'].entries()) await dialog.locator(`[name=bin${i}]`).fill(value)
  await button('Save snapshot').click()
  await expect(dialog).toContainText('100 ha across the reporting unit')
  await event('application').click()
  await dialog.getByLabel('Application date').fill('2024-05-09')
  await button('Add date').click()
  await expect(results).toHaveCount(0)
  await expect(dialog).toContainText('gaps in dated law')
  await expect(dialog).toContainText('later snapshot')
  await expect(dialog).not.toContainText('Example patch analysis')
  await expect(archive).toContainText('Location only')
  await expect(archive).not.toContainText('Test map version 2')
  await event('planning').click()
  await dialog.getByLabel('Planning date').fill('2024-02-27')
  await button('Add date').click()
  await expect(archive).toContainText('2021 map estimate')
  await expect(archive).not.toContainText('2022 map estimate')
  await event('application').click()
  await button('Size and retention').click()
  await expect(dialog).toContainText('No selected FPPR release')
  await event('approval').click()
  await expect(results).toContainText('Test-0')
  await expect(dialog).toContainText('Test decision')
  await button('PG order').click()
  await expect(dialog).toContainText('D.5(a)')
  await page.setViewportSize({ width: 371, height: 844 })
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true)
  // The chosen stage and view share an accent, distinct from the other tiles and the record.
  await expect
    .poll(() =>
      dialog.evaluate((d) => {
        const fill = (selector: string) => getComputedStyle(d.querySelector(selector)!).backgroundColor
        const chosen = fill('[data-phase="approval"]')
        return (
          chosen === fill('[aria-label="History view"] [aria-pressed="true"]') &&
          chosen !== fill('[data-phase="application"]') &&
          chosen !== fill('section')
        )
      }),
    )
    .toBe(true)
  await button('Landscape').click()
  await expect(archive).toContainText('Test map version 2')
  await expect(dialog.locator('summary')).toHaveCount(0)
  await expect(map).toHaveAttribute('aria-expanded', 'false')
  await expect.poll(() => map.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44)
  await map.click()
  await expect(results).toBeVisible()
  await map.click()
  await expect(results).not.toBeVisible()
  await dialog.getByRole('button', { name: /Sources and limits/ }).click()
  await expect(archive).toContainText('BC Vegetation Resources Inventory')
  await page.setViewportSize({ width: 320, height: 760 })
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true)
  await button('Edit record').click()
  await dialog.getByLabel('Record reference').fill('Corrected file')
  await button('Save record').click()
  await expect(dialog).toContainText('Corrected file')
  await event('start').click()
  await dialog.getByLabel('Cut start date').fill('2024-12-20')
  await button('Add date').click()
  await expect(archive).toContainText('2022 map estimate')
  await expect(archive).toContainText('Ownership and licences')
  await archive
    .getByRole('button', { name: /ha excluded/ })
    .first()
    .click()
  await expect(archive.getByText(/before exclusions/).first()).toBeVisible()
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true)
  await event('end').click()
  await dialog.getByLabel('Cut end date').fill('2025-02-27')
  await button('Add date').click()
  await expect(archive).toContainText('2023 burn severity')
  await expect(archive).toContainText('2024 burn severity')
  await button('With disturbance').click()
  await expect(archive).toContainText('high-severity burns on forest')
  await expect.poll(() => dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1)).toBe(true)
  await event('approval').click()
  await expect(archive).toContainText('Parcels and tree farm licences')
  await expect(archive).not.toContainText('Ownership and licences')
  await expect(archive).not.toContainText('2023 burn severity')
  await expect(button('Harvest only')).toHaveAttribute('aria-pressed', 'true')
})
