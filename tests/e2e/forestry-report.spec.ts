import { expect, test, type Page } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'

test.use({ serviceWorkers: 'block' })
// The Forestry page would otherwise read the block's public records from the live services.
test.beforeEach(({ page }) => page.addInitScript(() => localStorage.setItem('pgmaps-forestry-lookups', 'off')))
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

async function download(page: Page, label: string, name: string) {
  const pending = page.waitForEvent('download')
  await button(page, label).click()
  const file = await pending
  expect(file.suggestedFilename()).toBe(name)
  const chunks: Buffer[] = []
  for await (const chunk of await file.createReadStream()) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

test('the planning report carries a saved impact into both exports and drops outdated previews', async ({ page }) => {
  test.setTimeout(180_000)
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.goto('/dev/forestry/')
  await button(page, 'Open example plan').click({ timeout: 45_000 })
  await button(page, 'Use example').click()
  await button(page, 'Block checks').click()
  // The planner has a Block impact button of its own.
  await expect(page.getByRole('region', { name: 'Block plan', exact: true })).toContainText('Harvest in 2027')
  await button(page, 'Block impact').click()
  await expect(page.getByTestId('impact-totals')).toContainText('326.18 ha → 348.77 ha', { timeout: 45_000 })
  await button(page, 'Keep impact & return').click()
  await expect(page.getByRole('region', { name: 'Block plan', exact: true })).toContainText(
    '326.18 → 348.77 ha young forest',
  )

  await button(page, 'Planning report').click()
  const report = page.getByTestId('forestry-report')
  const title = report.getByTestId('document-title').getByRole('textbox')
  await title.fill('North ridge')
  await button(page, 'Build preview').click()
  await expect(report.locator('canvas').first()).toBeVisible({ timeout: 60_000 })

  const pdf = await PDFDocument.load(await download(page, 'Download PDF', 'North-ridge-planning-report.pdf'))
  expect(pdf.getPageCount()).toBeGreaterThanOrEqual(2)
  const docx = await download(page, 'Download Word', 'North-ridge-planning-report.docx')
  const text = strFromU8(unzipSync(docx)['word/document.xml'])
  for (const fact of ['North ridge', '2037', '326.18', '348.77', 'Block impact']) expect(text).toContain(fact)

  await title.fill('Revised title')
  await expect(report.locator('canvas')).toHaveCount(0)
  await expect(button(page, 'Download PDF')).toHaveCount(0)
  await expect(button(page, 'Download Word')).toHaveCount(0)
})
