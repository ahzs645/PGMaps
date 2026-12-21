import { expect, test } from '@playwright/test'
import { existsSync } from 'node:fs'

const example = 'tmp/streams/Prince-George.road.json'
test.use({ serviceWorkers: 'block', viewport: { width: 1512, height: 982 }, actionTimeout: 20000 })
test('a LiDAR road project keeps every crossing review visible in comparison and pricing', async ({
  page,
}, testInfo) => {
  test.skip(
    !existsSync(example),
    'Generate the local Prince George trial with scripts/watershed-atlas/stream-check/trial.ts',
  )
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
  await expect(page.getByLabel('Active road', { exact: true })).toContainText('Central', { timeout: 30000 })
  await page.getByRole('button', { name: 'Show how the covered estimate is calculated', exact: true }).click()
  const cost = page.getByRole('dialog', { name: 'Covered estimate', exact: true }).getByTestId('road-stream-screen')
  await cost.locator('summary').click()
  await expect(cost).toContainText('high constriction')
  await expect(cost).toContainText('fish status unknown')
  await expect(cost).toContainText('S3 if fish')
  await expect(cost).toContainText('edge or data gap')
  await cost.screenshot({ path: testInfo.outputPath('cost.png') })
  await page.keyboard.press('Escape')
  const tabs = page.getByRole('tablist', { name: 'Visible road pane', exact: true })
  if (await tabs.isVisible()) await tabs.getByRole('tab', { name: 'Detail', exact: true }).click()
  await page.getByRole('combobox', { name: 'Road detail view', exact: true }).click()
  await page.getByRole('option', { name: 'Compare', exact: true }).click()
  const compare = page.getByTestId('road-compare').getByTestId('road-stream-screen')
  await expect(compare.locator('summary')).toHaveCount(3)
  await compare.locator('summary').nth(1).click()
  await expect(compare.locator('details').nth(1)).toContainText('low constriction')
  await compare.locator('summary').nth(2).click()
  await expect(compare.locator('details').nth(2)).toContainText('Pipe width ratio unavailable')
  await expect(compare.locator('details').nth(1)).toContainText('2 terrain contacts')
  expect(errors).toEqual([])
})
