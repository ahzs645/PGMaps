import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
test('conflicting zoning follows each alternative into the mobile export', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/tests/e2e/fixtures/municipal.html?conflict')
  await page.getByText('Project and bylaw review').click()
  await expect(page.getByText('City zoning sources', { exact: true })).toBeVisible()
  await expect(page.getByText(/Compare these alternatives separately/)).toBeVisible()
  await page.getByText('Principal building or addition').click()
  await page.getByText(/Measurements ·/).click()
  await page.getByLabel('Height (m)', { exact: true }).fill('11.1')
  const pending = page.waitForEvent('download')
  await page.getByText('Export LegalKit findings').click()
  const report = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
  for (const code of ['AR3', 'RS2']) {
    expect(report.entries).toContainEqual(
      expect.objectContaining({
        id: expect.stringMatching(new RegExp('^' + code + '[.].*height[.]max$')),
        finding: expect.objectContaining({ status: 'review_required' }),
        details: expect.arrayContaining([
          { label: 'Evidence level', value: 'unresolved' },
          expect.objectContaining({ label: 'Only if the zone applies' }),
        ]),
      }),
    )
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
})

const observation = JSON.parse(await readFile('src/maps/bcassessment/bylaws/municipal/observation.json', 'utf8'))

test('municipal review loads on expansion, computes, exports and reopens a dated proposal', async ({ page }) => {
  // The day after the snapshot used to hide every project control.
  await page.clock.setFixedTime(new Date('2030-01-01T20:00:00Z'))
  await page.setViewportSize({ width: 375, height: 812 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('catalogue.json') && r.resourceType() === 'fetch') requests.push(r.url())
  })
  await page.goto('/tests/e2e/fixtures/municipal.html')
  const open = page.getByText('Project and bylaw review')
  await expect(open).toBeVisible()
  expect(requests).toHaveLength(0)
  await open.click()
  const date = page.getByLabel('Review date')
  await expect(date).toHaveValue(observation.observed)
  await expect(page.getByText(/This is a dated comparison only/)).toBeVisible()
  await page.getByText('Check today').click()
  await expect(date).toHaveValue('2030-01-01')
  await expect(page.getByText('Save review', { exact: true })).toBeDisabled()
  await page.getByText('Use ' + observation.observed + ' snapshot').click()
  await page.getByText('Principal building or addition').click()
  await page.getByText(/Measurements ·/).click()
  const height = page.getByLabel('Height (m)', { exact: true })
  await height.fill('11.1')
  await expect(page.getByText('11.1 · maximum 11', { exact: true })).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByText('Save review').click()
  const file = await (await download).path()
  const review = JSON.parse(await readFile(file, 'utf8'))
  expect(review.engineRevision).toMatch(/^[0-9a-f]{64}$/)
  expect(review.project.numbers.height).toBe(11.1)
  expect(review.sources['7850'].sha256).toBe(observation.documents['7850'])
  const findingsDownload = page.waitForEvent('download')
  await page.getByText('Export LegalKit findings').click()
  const report = JSON.parse(await readFile(await (await findingsDownload).path(), 'utf8'))
  expect(report.entries[0].finding.packVersion).toBe(review.engineRevision)
  expect(report.format).toBe('legalkit-findings/v1')
  expect(report.entries).toHaveLength(review.findings.length)
  expect(report.entries).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        finding: expect.objectContaining({
          status: 'review_required',
          summary: expect.stringContaining('11.1 · maximum 11'),
        }),
      }),
    ]),
  )
  expect(JSON.stringify(report)).not.toContain(review.pid)
  await height.fill('')
  await expect(page.getByText('11.1 · maximum 11', { exact: true })).toHaveCount(0)
  await page.locator('input[type=file]').setInputFiles({
    name: 'example.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...review, pid: '000000002' })),
  })
  await expect(page.getByText(/Choose an exported review/)).toBeVisible()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'saved.json', mimeType: 'application/json', buffer: await readFile(file) })
  await expect(height).toHaveValue('11.1')
  await date.fill('2020-01-01')
  await expect(page.getByText('No verified edition for this date')).toBeVisible()
  await expect(height).toHaveCount(0)
  await expect(page.getByText('Save review', { exact: true })).toBeDisabled()
  await page.getByText('Use ' + observation.observed + ' snapshot').click()
  await expect(height).toHaveValue('11.1')
  await page.getByText(/City register ·/).click()
  await page.getByLabel('Search City bylaws').fill('9227')
  await expect(page.getByText(/PDF missing/)).toBeVisible()
  await expect(page.getByText('Adoption minutes')).toHaveAttribute('href', /DocumentId=16742#page=13/)
  await page.getByLabel('Search City bylaws').fill('8943')
  await expect(page.getByText('Council packet')).toHaveAttribute('href', /DocumentId=1472#page=1/)
  expect(requests).toHaveLength(1)
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBeTruthy()
  expect(errors).toEqual([])
})
