import { expect, test } from '@playwright/test'

test('history keeps the events separate and withholds a later inventory', async ({ page }) => {
  test.setTimeout(240_000)
  await page.setViewportSize({ width: 1440, height: 1000 })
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
  await button('Add event').click()
  await expect(button('Cutblock size')).toBeVisible()
  await button('Landscape').click()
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
  await button('Add event').click()
  await expect(dialog).toContainText('later snapshot')
  await expect(dialog).not.toContainText('Example patch analysis')
  await button('Pathways').click()
  await expect(dialog).toContainText('No selected FPPR release')
  await event('approval').click()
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
  await button('Edit record').click()
  await dialog.getByLabel('Record reference').fill('Corrected file')
  await button('Save record').click()
  await expect(dialog).toContainText('Corrected file')
})
