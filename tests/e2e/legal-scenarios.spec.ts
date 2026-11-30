import { expect, test } from '@playwright/test'

/**
 * The example scenarios shared by the legal rules workbench and the legal review tool
 * (`src/lib/legal/scenarios`): each loads in either page and reads the same way.
 */

test('the workbench loads a back-test case and replays it on its recorded dates', async ({ page }) => {
  await page.goto('/dev/legal-rules')
  await expect(page.getByRole('heading', { name: 'Short answers' })).toBeVisible()
  await expect(page.getByTestId('lw-package-table').getByText('bc.fppr', { exact: true })).toBeVisible()
  await page.getByRole('tab', { name: /^Scenarios/ }).click()
  await page
    .getByRole('button', { name: 'Load Dry Creek: a 363 ha block on its recorded dates in the workbench' })
    .click()
  await expect(page.getByRole('status')).toContainText('Loaded the scenario “Dry Creek')
  const banner = page.getByTestId('lw-scenario-banner')
  await expect(banner).toContainText('Dry Creek')
  const fppr = page.locator('[data-release="bc.fppr@1.3.2014063001"]')
  await expect(fppr.getByText('Cutblock size · 40 ha regions · Review required', { exact: true })).toBeVisible()
  await expect(fppr.getByText(/Exception relied on/)).toBeVisible()
  // The recorded start: no FPPR release holds it, so its rules are not assessed and say so.
  await banner.getByRole('button', { name: /Recorded start/ }).click()
  const current = page.locator('[data-release="bc.fppr@1.3.0"]')
  await expect(current.getByText(/Not assessed on June 24, 2013/)).toBeVisible()
  await expect(current.getByText('Cutblock size · 40 ha regions · Review required', { exact: true })).toHaveCount(0)
})

test('a scenario opened from the workbench becomes a case in the legal review tool', async ({ page }) => {
  await page.goto('/dev/legal-rules?tab=scenarios')
  await page.getByRole('link', { name: 'Open Omineca block over 60 ha in the legal review tool' }).click()
  await expect(page).toHaveURL(/\/dev\/forestry\/legal-review/)
  await expect(page.getByTestId('case-scenario')).toContainText('Raised for review')
  const fppr = page.getByTestId('legal-review-case').locator('[data-release="bc.fppr@1.3.0"]').first()
  await expect(fppr).toContainText('1 need review')
  // The review tool's own list adds another scenario beside it.
  await page.getByRole('tab', { name: /Cases/ }).click()
  await page.getByRole('button', { name: 'Add the scenario A culvert on a fish stream without fish passage' }).click()
  await expect(page.getByTestId('case-scenario')).toContainText('fish passage')
  await page.getByRole('tab', { name: /Cases/ }).click()
  await expect(page.getByTestId('legal-review-cases').getByRole('button')).toHaveCount(2)
})

test('the legal review tool opens every scenario as one review, each with its findings', async ({ page }) => {
  await page.goto('/dev/forestry/legal-review')
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Open every scenario as a new review' }).click()
  await expect(page.getByTestId('legal-review-cases').getByRole('button')).toHaveCount(10)
  await page
    .getByTestId('legal-review-cases')
    .getByRole('button', { name: /A view over Partial retention/ })
    .click()
  await page
    .getByRole('tab', { name: /Review/ })
    .first()
    .click()
  await expect(page.getByTestId('case-scenario')).toContainText('above Partial retention')
})

test('packages show their releases and rules, and the coverage map opens a section', async ({ page }) => {
  await page.goto('/dev/legal-rules?tab=packages')
  const fppr = page.locator('[data-instrument="bc.fppr"]')
  // The workbench starts on the landscape releases, the FPPR's current one among them.
  const current = fppr.getByRole('checkbox', { name: /Forest Planning and Practices Regulation · 1\.3\.0$/ })
  await expect(current).toBeChecked()
  await current.uncheck()
  await page.getByRole('tab', { name: /^Review/ }).click()
  await expect(page.locator('[data-release="bc.fppr@1.3.0"]')).toHaveCount(0)
  await page.getByRole('tab', { name: /^Packages/ }).click()
  await fppr.getByRole('button', { name: 'Details' }).first().click()
  const dialog = page.getByTestId('lw-package-dialog')
  await expect(dialog.getByText('Cutblock size · 60 ha regions')).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('tab', { name: 'Law coverage' }).click()
  await expect(page.getByTestId('law-sources')).toBeVisible()
  await page
    .getByRole('list', { name: /Sections of Forest Planning and Practices Regulation/ })
    .getByRole('listitem', { name: /^s\. 64:/ })
    .click()
  await expect(page.getByRole('dialog')).toContainText('s. 64')
})
