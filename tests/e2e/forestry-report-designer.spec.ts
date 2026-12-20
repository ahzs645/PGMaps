import { test, expect } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { unzipSync, strFromU8 } from 'fflate'
import { choose } from './styled-select'

test('the designer filters a projection once for the chart, table and downloads', async ({ page }, info) => {
  test.setTimeout(660_000)
  page.setDefaultTimeout(190_000)
  await page.routeWebSocket(/.*/, () => {})
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 950 })
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/block-planning?interface=guided', { waitUntil: 'commit' })
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await page.getByTestId('block-planning-trend').waitFor()
  await page.getByRole('button', { name: 'Save & export', exact: true }).first().click()
  const dialog = page.getByTestId('block-planning-export')
  await dialog.getByRole('button', { name: 'Report designer', exact: true }).click()
  const panel = dialog.getByTestId('report-designer')
  const btn = (name: string) => panel.getByRole('button', { name, exact: true })
  await panel.getByRole('table', { name: 'Report summary' }).waitFor()
  await page.screenshot({ path: info.outputPath('designer.png') })
  await btn('Filter').click()
  const query = panel.getByRole('textbox', { name: 'Filter expression' })
  await query.fill('Year <= 2036')
  await expect(panel).toContainText('9 of 33 records', { timeout: 45_000 })
  await page.screenshot({ path: info.outputPath('query.png') })
  await btn('Done').click()
  await btn('Presets').click()
  await panel.getByLabel('Preset name').fill('First three periods')
  await btn('Save preset').click()
  await btn('Reset report').click()
  await expect(panel).toContainText('33 of 33 records')
  await btn('Presets').click()
  await panel.getByLabel('Saved reports').selectOption({ label: 'First three periods' })
  await expect(panel).toContainText('9 of 33 records')
  const chart = panel.locator('[data-report-chart] svg')
  await expect(chart.getByRole('button')).toHaveCount(9)
  await chart.getByRole('button').first().press('Enter')
  await expect(panel.getByRole('table', { name: 'Source records' })).toBeVisible()
  await btn('Close records').click()
  await btn('Pivot').click()
  await page.screenshot({ path: info.outputPath('pivot.png') })
  await btn('Done').click()
  const format = panel.getByRole('combobox', { name: 'Report format' })
  for (const [kind, ext] of [
    ['xlsx', 'xlsx'],
    ['embedded', 'docx'],
    ['pdf', 'pdf'],
    ['csv', 'csv'],
    ['html', 'html'],
    ['docx', 'docx'],
  ]) {
    if (kind !== 'xlsx') await choose(format, { value: kind })
    const download = page.waitForEvent('download', { timeout: 100_000 })
    await btn('Download').click()
    const file = await download
    const path = info.outputPath((kind === 'docx' ? 'standalone.' : 'summary.') + ext)
    await file.saveAs(path)
    const bytes = await readFile(path)
    if (kind === 'xlsx' || kind === 'embedded') {
      const zip = unzipSync(bytes)
      const book = kind === 'xlsx' ? zip : unzipSync(zip['word/embeddings/Workbook.xlsx'])
      expect(strFromU8(book['xl/pivotCache/pivotCacheRecords1.xml'])).toContain('count="9"')
      expect(book['xl/charts/chart1.xml']).toBeDefined()
      if (kind === 'embedded') expect(strFromU8(zip['word/document.xml'])).toContain('Excel.Sheet.12')
    } else if (kind === 'docx') {
      const zip = unzipSync(bytes)
      expect(zip['word/embeddings/Workbook.xlsx']).toBeUndefined()
      expect(strFromU8(zip['word/document.xml'])).toContain('9 of 33 records')
    } else if (kind === 'html') {
      expect(bytes.toString('utf8')).toContain('9 of 33 records')
      expect(bytes.toString('utf8')).toContain('data:image/svg+xml;base64,')
    } else if (kind === 'pdf') expect(bytes.toString('ascii', 0, 4)).toBe('%PDF')
    else expect(bytes.toString('utf8').trim().split(/\r?\n/)).toHaveLength(4)
  }
  await panel.getByLabel('Data table').selectOption('history')
  await expect(panel).toContainText('96 of 96 records')
  await page.screenshot({ path: info.outputPath('historical-boxes.png') })
  await page.setViewportSize({ width: 390, height: 840 })
  await panel.scrollIntoViewIfNeeded()
  await expect.poll(() => chart.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(390)
  await expect.poll(() => chart.evaluate((el) => el.viewBox.baseVal.width)).toBeLessThan(500)
  await page.screenshot({ path: info.outputPath('narrow.png') })
  expect(pageErrors).toEqual([])
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(3)
})
