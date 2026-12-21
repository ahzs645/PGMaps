import { expect, test } from '@playwright/test'

const shape = {
  type: 'LineString',
  coordinates: [
    [-122.77, 53.99],
    [-122.76, 53.995],
  ],
}

test('routes the same proposed road by responsible party and carries evidence into the export', async ({ page }) => {
  test.setTimeout(120_000)
  await page.goto('/dev/forestry/legal-review')
  await page.getByRole('tab', { name: 'Cases', exact: true }).click({ timeout: 80_000 })
  await page.getByLabel('Import a GeoJSON file of shapes').setInputFiles({
    name: 'road.geojson',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ type: 'Feature', geometry: shape, properties: { name: 'Test road' } })),
  })
  await page
    .getByRole('tab', { name: /Evidence/ })
    .first()
    .click()
  const review = page.getByTestId('legal-review-case')
  const approval = review.getByRole('region', { name: 'Proponent and approval pathways' })
  const choose = async (label: string, option: string | RegExp) => {
    await approval.getByRole('combobox', { name: label, exact: true }).click()
    await page.getByRole('option', { name: option, exact: typeof option === 'string' }).click()
  }
  await review.getByLabel('Legal assessment date', { exact: true }).fill('2026-11-17')
  // The pathways are folded under one row while nothing is recorded.
  const fold = review.getByRole('button', { name: /^Proponent and approval pathways/ })
  if ((await fold.getAttribute('aria-expanded')) === 'false') await fold.click()
  await choose('Responsible party', 'BC Timber Sales / Timber Sales Manager')
  await choose('Activity to review', 'Construct a timber access road')
  await choose('Land status', 'Crown land')
  await choose('Natural resource district', /^Prince George/)
  await expect(approval.getByRole('button', { name: /Government road construction/ })).toBeVisible()

  await choose('Responsible party', 'Timber Sale Licence holder')
  await choose('Tenure for this activity', 'Timber Sale Licence')
  await expect(approval.getByRole('button', { name: /Road permit.*Timber Sales Manager/ })).toBeVisible()

  await choose('Responsible party', 'Other Crown tenure holder')
  await choose('Tenure for this activity', 'Other eligible Forest Act tenure')
  await approval.getByRole('button', { name: /Road permit.*District Manager/ }).click()
  await choose('Recorded outcome', 'Granted')
  await approval.getByRole('textbox', { name: 'Issuing office' }).fill('District Manager')
  await approval.getByLabel('Decision date').fill('2026-11-16')
  await approval.getByRole('textbox', { name: 'Decision reference' }).fill('RP-123')
  await approval.getByRole('textbox', { name: 'Area or road segments covered' }).fill('0–200 m')
  await approval.getByRole('textbox', { name: 'Conditions' }).fill('Work within the flagged limits')
  await expect(approval.getByText('Decision recorded', { exact: true })).toBeVisible()

  await review.getByLabel('Legal assessment date', { exact: true }).fill('2026-11-18')
  await expect(approval.getByText('Recheck recorded evidence', { exact: true })).toBeVisible()
  await page
    .getByRole('button', { name: /Save & export/ })
    .first()
    .click()
  const frame = page.getByTestId('legal-review-summary').frameLocator('iframe')
  await expect(frame.getByText(/Recheck recorded evidence.*RP-123/)).toBeVisible()
})
