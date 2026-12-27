import { expect, test } from '@playwright/test'
import { choose } from './styled-select'

test.use({
  serviceWorkers: 'block',
  contextOptions: { reducedMotion: 'reduce' },
  viewport: { width: 1480, height: 940 },
})
test.setTimeout(120_000)

test('compares the same crowns, scans only on demand and reuses the results across detectors', async ({ page }) => {
  const points: string[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    const name = url.pathname.split('/').pop()!
    // Vite's ?url modules resolve asset URLs; only count the actual point fetches.
    if (r.resourceType() === 'fetch' && !url.searchParams.has('url') && /^\d+-\d+[-.].*grid$/.test(name))
      points.push(name)
  })
  await page.goto('/dev/lidar/inventory/?stems=1')
  const panel = page.locator('[aria-label="Stem comparison"]')
  await expect(panel).toContainText('239 / 360', { timeout: 60_000 })
  await expect(panel).toContainText('8 → 2')
  await expect(panel).toContainText('No safety rating or failure probability')
  const colour = page.getByLabel('Inventory map colour', { exact: true })
  await choose(colour, 'stemDiameters')
  await expect(page.locator('[data-pane-title]')).toHaveText(['Jucker DBH · cm', 'Alternative DBH · cm'])
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(2)
  await choose(page.getByLabel('Stem list', { exact: true }), 'changed')
  await expect(page.getByText(/^6 candidates ·/)).toBeVisible()
  await page.getByRole('button', { name: '14-6 / #70', exact: true }).click()
  await expect(panel).toContainText('100.03 → 92.86')
  await choose(colour, 'stemRatios')
  await expect(panel).toContainText('14-6 / #70')
  expect(points).toHaveLength(0)
  await panel.getByRole('button', { name: 'Check original returns' }).click()
  await expect(panel).toContainText('360 checked in this view · 0 fitted DBH · 0 lower axes', { timeout: 60_000 })
  await choose(colour, 'stemSupport')
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(1)
  await choose(page.getByLabel('Inventory method', { exact: true }), 'forainet')
  await expect(panel).toContainText('407 checked in this view')
  await expect(panel).toContainText('223 / 407')
  expect(points).toHaveLength(7)
  expect(new Set(points).size).toBe(7)
})

test('a matched property stem and field signs belong to one run', async ({ page }) => {
  await page.goto('/dev/lidar/inventory/?property=1&stems=1')
  const run = page.getByText('Run inventory', { exact: true }).first()
  await run.click({ timeout: 60_000 })
  const panel = page.locator('[aria-label="Stem comparison"]')
  await expect(panel).toContainText('1806 / 1821', { timeout: 60_000 })
  await expect(panel).toContainText('843 → 310')
  await panel.getByRole('button', { name: 'Next change' }).click()
  await panel.getByRole('button', { name: 'Match a dense scan' }).click()
  const input = panel.locator('input[type=file]')
  // Known 30 cm horizontal sections on a straight, gently leaning axis.
  const rows = ['x_m,y_m,height_m']
  for (const z of [1.3, ...Array.from({ length: 11 }, (_, i) => 1 + i / 2)]) {
    for (let i = 0; i < 32; i++) {
      const angle = (2 * Math.PI * i) / 32
      rows.push([0.05 * z + 0.15 * Math.cos(angle), 0.15 * Math.sin(angle), z].join(','))
    }
  }
  await input.setInputFiles({ name: 'stem.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.join('\n')) })
  await expect(panel).toContainText('1 fitted DBH · 1 lower axis')
  await expect(panel).toContainText('2.86 °')
  await panel.getByRole('button', { name: 'Field observations' }).click()
  await panel.getByText('Root or soil movement', { exact: true }).click()
  await panel.getByText('Exposed person or asset', { exact: true }).click()
  await expect(panel).toContainText('Field concern and target')
  await page.getByRole('button', { name: 'Change property or settings' }).click()
  await run.click()
  await page.getByRole('button', { name: 'Compare stems' }).click({ timeout: 60_000 })
  await expect(panel).toContainText('1806 / 1821')
  await expect(panel).not.toContainText('1 fitted DBH')
  await expect(panel).not.toContainText('Field concern and target')
})
