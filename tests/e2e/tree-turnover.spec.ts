import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type Route } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { choose, expectSelected } from './styled-select'

const report = '/dev/reports/tree-turnover'
const select = (page: Page, name: string) => page.getByRole('combobox', { name, exact: true })
const summary = (page: Page) => page.getByLabel('Selected sample').locator('dd')

test('search finds the reports index and loads the observations only when the study opens', async ({ page }) => {
  const files: string[] = []
  page.on('request', (request) => {
    if (request.resourceType() === 'fetch' && /\/intervals(?:-[\w-]+)?\.json/.test(request.url()))
      files.push(request.url())
  })
  await page.goto('/dev')
  const open = page.getByRole('button', { name: 'Open search', exact: true })
  const query = page.locator('#global-search-input')
  await open.click()
  await query.fill('research reports')
  await page.getByRole('option', { name: /Research reports/ }).click()
  await expect(page.getByRole('link', { name: 'Read report' })).toBeVisible()
  expect(files).toHaveLength(0)
  await open.click()
  await query.fill('tree turnover')
  await page.getByRole('option', { name: /BC tree turnover report/ }).click()
  await expect(summary(page).nth(2)).toHaveText('311')
  await choose(select(page, 'Forest type'), 'mixed')
  await expect(summary(page).nth(2)).toHaveText('32')
  expect(files).toHaveLength(1)
})

test('the Dev library and the forestry catalogue lead to the same printable report', async ({ page }) => {
  await page.goto('/dev')
  await page.getByRole('link', { name: 'Open Reports', exact: true }).click()
  await expect(page).toHaveURL(/\/dev\/reports$/)
  await page.getByRole('link', { name: 'Read report' }).click()
  await expect(page).toHaveURL(new RegExp(report + '$'))
  await expect(summary(page)).toHaveText(['885', '223', '311', '64'])
  await expect(page.getByText('1.28%', { exact: true }).first()).toBeVisible()
  await page.getByTestId('xy-plot').focus()
  await page.keyboard.press('+')
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toBeVisible()
  await choose(select(page, 'Compare by'), 'midpoint')
  await choose(select(page, 'Annual rate'), 'recruitment')
  await expect(page.getByRole('button', { name: 'Reset zoom' })).toHaveCount(0)
  await expect(page.getByTestId('xy-plot')).toHaveAttribute('aria-label', /Recruitment.*midpoint/)
  await choose(select(page, 'Weighting'), 'unit')
  await expect(page.getByText('0.88%', { exact: true }).first()).toBeVisible()
  await page.reload()
  await expectSelected(select(page, 'Compare by'), 'midpoint')
  await expectSelected(select(page, 'Annual rate'), 'recruitment')
  await expectSelected(select(page, 'Weighting'), 'unit')
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')))
  const sheet = page.locator('[data-print-sheet]')
  await expect(sheet).toContainText('Each unit equally')
  await expect(sheet).toContainText('Sources and licences')
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')))
  await expect(sheet).toHaveCount(0)
  await page.goto('/dev/forestry/tools')
  await expect(page.locator('a[href="' + report + '"]')).toBeVisible()
})

test('phone layout, a missing region and the full interval export', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(report + '?forest=mixed')
  await expect(summary(page).nth(2)).toHaveText('32')
  await expect(page.getByText('No matching intervals')).toBeVisible()
  const summaryDownload = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Regions CSV' }).click()
  const regions = await summaryDownload
  expect(regions.suggestedFilename()).toBe('bc-tree-turnover-mixed-shared-interval-regions.csv')
  const groups = (await readFile(await regions.path(), 'utf8')).trim().split(/\r?\n/)
  expect(groups).toHaveLength(4)
  expect(groups[3]).toBe('"Boreal","mixed","shared","interval","0","0","0","0","","","","","","",""')
  await choose(select(page, 'Forest type'), 'all')
  await expectSelected(select(page, 'Forest type'), 'all')
  await choose(select(page, 'Census midpoints'), 'full')
  await expect(summary(page)).toHaveText(['1030', '266', '801', '71'])
  await expect(page.getByText(/The interior pattern reverses/)).toBeVisible()
  await expect(page.getByText('No matching intervals')).toHaveCount(0)
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Intervals CSV' }).click()
  const file = await downloading
  expect(file.suggestedFilename()).toBe('bc-tree-turnover-all-full-intervals.csv')
  const rows = (await readFile(await file.path(), 'utf8')).trim().split(/\r?\n/)
  expect(rows.length).toBe(802)
  expect(rows[0]).toContain('Survivors')
  expect(rows[1]).toContain('U001')
  await page.getByRole('button', { name: /Census intervals/ }).click()
  const table = page.getByRole('region', { name: 'Census intervals', exact: true })
  await expect(table.locator('tbody tr')).toHaveCount(801)
  const article = page.locator('article').first()
  expect(await article.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
})

test('Save report writes the current selection and chart through Document Kit', async ({ page }) => {
  await page.goto(report + '?period=full&basis=unit&x=temperature&y=turnover')
  await choose(select(page, 'Annual rate'), 'recruitment')
  await expectSelected(select(page, 'Annual rate'), 'recruitment')
  await page.getByRole('button', { name: 'Save report' }).click()
  const panel = page.getByRole('dialog', { name: 'Tree turnover report' })
  const save = async (format: string) => {
    const pending = page.waitForEvent('download')
    await panel.getByRole('button', { name: format, exact: true }).click()
    const file = await pending
    return { name: file.suggestedFilename(), bytes: await readFile(await file.path()) }
  }
  await expect(panel.getByRole('button', { name: 'Word', exact: true })).toBeVisible({ timeout: 45000 })
  const first = unzipSync((await save('Word')).bytes)
  const xml = strFromU8(first['word/document.xml'])
  expect(xml.match(/<w:tbl>/g)).toHaveLength(2)
  expect(xml).toContain('710 intervals')
  expect(xml).toContain('0.84% mortality and 0.70% recruitment')
  const chart = strFromU8(first['word/media/image1.svg'])
  expect(chart).toContain('Mean annual temperature')
  expect(chart).toContain('Recruitment')
  expect((await save('PDF')).bytes.subarray(0, 5).toString()).toBe('%PDF-')
  await panel.getByRole('textbox', { name: 'Title', exact: true }).fill('Interior sensitivity')
  await panel.getByRole('checkbox', { name: 'Climate and time chart' }).uncheck()
  await panel.getByRole('checkbox', { name: 'Ecological zones' }).uncheck()
  const current = await save('Web page')
  expect(current.name).toBe('Interior-sensitivity-conifer-full-unit.html')
  const html = current.bytes.toString()
  expect(html).toContain('Interior sensitivity')
  expect(html).toContain('Data and licences')
  expect(html).not.toContain('Ecological zones')
  expect(html).not.toContain('<svg')
})

test.describe('without an offline copy', () => {
  // A service worker can serve the production assets without reaching page.route.
  test.use({ serviceWorkers: 'block' })

  function failFetch(route: Route) {
    // Leave Vite's ?url modules intact. Only the subsequent fetch should fail.
    if (route.request().resourceType() !== 'fetch') return route.continue()
    return route.fulfill({ status: 503, body: 'unavailable' })
  }

  test('a failed read can be retried without changing the selection', async ({ page }) => {
    const data = /\/intervals(?:-[\w-]+)?\.json(?:\?.*)?$/
    await page.route(data, failFetch)
    await page.goto(report + '?forest=broadleaf&period=full')
    const retry = page.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeVisible()
    await page.unroute(data)
    await retry.click()
    await expect(summary(page).nth(2)).toHaveText('14')
    await expectSelected(select(page, 'Forest type'), 'broadleaf')
  })

  test('Word and HTML remain available if PDF fonts fail and reopening retries the fonts', async ({ page }) => {
    const fonts = /\/Arimo-[^/]+\.ttf(?:\?.*)?$/
    await page.route(fonts, failFetch)
    await page.goto(report)
    const save = page.getByRole('button', { name: 'Save report', exact: true })
    await save.click()
    const panel = page.getByRole('dialog', { name: 'Tree turnover report' })
    const pdf = panel.getByRole('button', { name: 'PDF', exact: true })
    await expect(panel).toContainText('PDF unavailable', { timeout: 45000 })
    await expect(panel.getByRole('button', { name: 'Word', exact: true })).toBeEnabled()
    await expect(panel.getByRole('button', { name: 'Web page', exact: true })).toBeEnabled()
    await expect(pdf).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
    await page.unroute(fonts)
    await save.click()
    await expect(pdf).toBeEnabled({ timeout: 45000 })
    await expect(panel).not.toContainText('PDF unavailable')
  })
})
