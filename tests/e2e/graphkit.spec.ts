import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'

test.use({ serviceWorkers: 'block' })
test('BCER renders GraphKit marks, edits an isolated copy, exports a PDF and keeps ranked navigation', async ({
  page,
}) => {
  const points = [
    { label: '2023', value: 1 },
    { label: '2024', value: 4 },
    { label: '2025', value: 2 },
  ]
  await page.route('https://projects.ahmadjalil.com/BCER/data/**', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').pop()
    const json =
      file === 'dashboard.json.gz'
        ? {
            totalWells: 3,
            totalHorizontal: 1,
            totalVertical: 2,
            topAreas: [{ areaCode: 11, areaDesc: 'Northern', count: 3 }],
            topFormations: [],
            orientationBreakdown: [],
            recentWells: [],
            productionLeaders: [],
          }
        : file === 'aggregate-production.json.gz'
          ? {
              wellCount: 3,
              earliestFirstProd: null,
              latestFirstProd: null,
              monthlyProduction: points,
              monthlyAvgDaily: points,
              calendarYearProduction: points,
              fiscalYearProduction: points,
            }
          : file === 'search.json.gz'
            ? []
            : file === 'meta.json.gz'
              ? {}
              : null
    return json ? route.fulfill({ json }) : route.fulfill({ status: 404 })
  })
  await page.goto('/dev/bcer/?view=dashboard')
  const plot = page.getByRole('img', { name: 'Monthly gas by month from first production' })
  await expect(plot.locator('[data-graphkit="line"]')).toBeVisible()
  const bars = page.getByRole('img', { name: 'Gas by fiscal year' })
  await expect(bars.locator('[data-graphkit="bar"]')).toHaveCount(3)
  await plot.locator('..').getByRole('button', { name: 'Report figure' }).click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const editor = page.locator('.gk-editor').first()
  const title = editor.getByLabel('Figure title')
  await title.fill('Monthly check')
  await editor.getByText('Panel 1', { exact: false }).click()
  await editor.getByRole('button', { name: 'Add reference line' }).click()
  await editor.getByLabel('Reference value').fill('3')
  const data = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'Chart JSON' }).click()
  const source = JSON.parse(await readFile(await (await data).path(), 'utf8')).source
  expect(source.options.title).toBe('Monthly check')
  expect(source.panels[0].references[0].value).toBe(3)
  const pdf = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'PDF', exact: true }).click()
  expect((await readFile(await (await pdf).path())).subarray(0, 5).toString()).toBe('%PDF-')
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(plot).toBeVisible()
  await page.getByRole('img', { name: 'Top areas by well count' }).locator('[data-graphkit="bar"]').click()
  await expect(page).toHaveURL(/view=areas&area=11/)
})

test('a LiDAR histogram opens both survey series for editing', async ({ page }) => {
  await page.goto('/dev/lidar/change')
  const chart = page.getByLabel('Share of cells by maximum height')
  await expect(chart.locator('[data-graphkit="measure"]')).toHaveCount(20)
  await chart.locator('..').getByRole('button', { name: 'Report figure', exact: true }).first().click()
  await page.getByRole('button', { name: 'Edit report figure' }).click()
  const editor = page.locator('.gk-editor').first()
  const download = page.waitForEvent('download')
  await editor.getByRole('button', { name: 'Chart JSON' }).click()
  const source = JSON.parse(await readFile(await (await download).path(), 'utf8')).source
  expect(source.series).toHaveLength(2)
  expect(source.options.categories).toHaveLength(10)
})

test('material slices select the matching legend category and keep the report available', async ({ page }) => {
  await page.goto('/dev/trace')
  const segments = page.locator('[data-graphkit="slice"]')
  await expect(segments).toHaveCount(4)
  await segments.nth(1).dispatchEvent('click')
  const choice = page.getByRole('button', { name: /kg/, pressed: true })
  await expect(choice).toHaveCount(1)
  await expect(segments.first()).toHaveAttribute('opacity', '0.4')
  await choice.click()
  await expect(segments.first()).toHaveAttribute('opacity', '1')
  await page.getByRole('button', { name: 'Report figure', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Edit report figure' })).toBeVisible()
})
