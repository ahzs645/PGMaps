import { expect, test } from '@playwright/test'
import profile from '../../packages/legal-rules/forestry-profile.json' with { type: 'json' }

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
  await expect(fppr.getByText(/Proposed · conditions untested/)).toBeVisible()
  // The recorded start: no FPPR release holds it, so its rules are not assessed and say so.
  await banner.getByRole('button', { name: /Recorded start/ }).click()
  const current = page.locator('[data-release="bc.fppr@1.5.0"]')
  await expect(current.getByText(/Not assessed on June 24, 2013/)).toBeVisible()
  await expect(current.getByText('Cutblock size · 40 ha regions · Review required', { exact: true })).toHaveCount(0)
})

test('a scenario opened from the workbench becomes a case in the legal review tool', async ({ page }) => {
  await page.goto('/dev/legal-rules?tab=scenarios')
  await page.getByRole('link', { name: 'Open Omineca block over 60 ha in the legal review tool' }).click()
  await expect(page).toHaveURL(/\/dev\/forestry\/legal-review/)
  await expect(page.getByTestId('case-scenario')).toContainText('Raised for review')
  // The review opens on what is left to do: the raised rule first, with its instrument.
  const review = page.getByTestId('legal-review-case')
  const raised = review.locator('[data-worklist="raised"]')
  const cutblock = raised.locator('[data-raised="limit-60"]')
  await expect(cutblock).toContainText('Cutblock size · 60 ha regions')
  await cutblock.getByRole('button', { name: /^How this was reached/ }).click()
  await expect(cutblock.getByText(/answer 63 ha/)).toBeVisible()
  await cutblock.getByRole('button', { name: /^BC Forest Planning and Practices Regulation, 64/ }).click()
  const provision = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: /Regulation, 64/ }) })
  await expect(provision.getByRole('link', { name: /Open this section on BC Laws/ }).first()).toHaveAttribute(
    'href',
    /bclaws\.gov\.bc\.ca\/civix\/document\/.+#section64$/,
  )
  await provision.getByRole('button', { name: 'Close provision' }).click()
  // The complete record, under its kinds of law, is one press away and counts the same release.
  await review.getByRole('button', { name: 'All rules, by law' }).click()
  const fppr = review.locator('[data-release="bc.fppr@1.5.0"]').first()
  await expect(fppr).toContainText('1 need review')
  await review.getByRole('button', { name: 'To do', exact: true }).click()
  // The review tool's own list adds another scenario beside it.
  await page.getByRole('tab', { name: /Cases/ }).click()
  await page.getByRole('button', { name: 'Add the scenario A culvert on a fish stream without fish passage' }).click()
  await expect(page.getByTestId('case-scenario')).toContainText('fish passage')
  await page.getByRole('tab', { name: /Cases/ }).click()
  await expect(page.getByTestId('legal-review-cases').getByRole('button')).toHaveCount(2)
})

test('a different size exception requires its own decision', async ({ page }) => {
  await page.goto('/dev/forestry/legal-review?scenario=omineca-block')
  const claim = page.locator('[data-raised="limit-60"] [data-exception-claim="limit-60"]')
  const select = claim.getByRole('combobox')
  await select.click()
  for (const name of [/Recovery of damaged timber/, /Sanitation treatment/, /Natural disturbance design/])
    await expect(page.getByRole('option', { name })).toBeVisible()
  await page.getByRole('option', { name: /approved forest stewardship plan/ }).click()
  const date = claim.getByLabel('Decision date')
  await date.fill('2026-10-01')
  await expect(date).toHaveValue('2026-10-01')
  await select.click()
  await page.getByRole('option', { name: /ministerial exemption for a forest operations plan/ }).click()
  await expect(date).toHaveValue('')
})

test('the legal review tool opens every scenario as one review, each with its findings', async ({ page }) => {
  await page.goto('/dev/forestry/legal-review')
  page.on('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: 'Open every scenario as a new review' }).click()
  await expect(page.getByTestId('legal-review-cases').getByRole('button')).toHaveCount(10)
  await expect(page.getByTestId('legal-review-cases').locator('[data-graphkit="measure"]').first()).toBeVisible()
  await page.getByRole('button', { name: 'Rule counts by case' }).click()
  await expect(page.getByRole('button', { name: 'Edit report figure' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page
    .getByTestId('legal-review-cases')
    .getByRole('button', { name: /A view over Partial retention/ })
    .click()
  await page
    .getByRole('tab', { name: /Evidence/ })
    .first()
    .click()
  await expect(page.getByTestId('case-scenario')).toContainText('above Partial retention')
})

test('packages show their releases and rules, and the coverage map opens a section', async ({ page }) => {
  await page.goto('/dev/legal-rules?tab=packages')
  const fppr = page.locator('[data-instrument="bc.fppr"]')
  // The workbench starts on the landscape releases, the FPPR's current one among them.
  const current = fppr.getByRole('checkbox', { name: /Forest Planning and Practices Regulation · 1\.5\.0$/ })
  await expect(current).toBeChecked()
  await current.uncheck()
  await page.getByRole('tab', { name: /^Review/ }).click()
  await expect(page.locator('[data-release="bc.fppr@1.5.0"]')).toHaveCount(0)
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

test('the review tool lists what is left to do, keeps an answered question in place, and shows what the date leaves unassessed', async ({
  page,
}) => {
  await page.goto('/dev/forestry/legal-review?scenario=dry-creek')
  const review = page.getByTestId('legal-review-case')
  await expect(review).toHaveAttribute('data-review-view', 'todo')
  // The four tiles: each is a switch named with its count.
  const tiles = review.getByLabel('What the review comes to')
  const count = async (label: RegExp) =>
    Number((await tiles.getByRole('button', { name: label }).getAttribute('aria-label'))!.match(/: (\d+)\./)![1])
  const questions = await count(/^Questions to answer/)
  expect(await count(/^Raised for review/)).toBe(1)
  expect(await count(/^Rules not assessed/)).toBeGreaterThan(0)

  // One press answers a yes or no; the question stays where it was, and the count drops.
  const mackenzie = review.getByRole('region', { name: 'Mackenzie landscape biodiversity order' })
  await expect(mackenzie.getByTestId('question-decides')).toContainText('Decides 4 rules')
  await mackenzie.getByRole('button', { name: 'No', exact: true }).click()
  await expect(mackenzie.getByRole('button', { name: 'No', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(mackenzie.getByTestId('question-answered')).toContainText('settled 4 rules')
  expect(await count(/^Questions to answer/)).toBe(questions - 1)
  // Pressed again, the answer is taken back.
  await mackenzie.getByRole('button', { name: 'No', exact: true }).click()
  expect(await count(/^Questions to answer/)).toBe(questions)

  // Only the last answer is kept in place: an earlier one leaves the list for Answers given.
  const minerals = review.getByRole('region', { name: 'BC mineral tenures and mines' })
  await expect(minerals).toHaveCount(0) // not assessed on this date, so it asks nothing
  const visual = review.getByRole('region', { name: /^Visual quality objectives/ })
  await visual.locator('[data-question="scenic-no-vqo"]').getByRole('button', { name: 'No', exact: true }).click()
  await mackenzie.getByRole('button', { name: 'No', exact: true }).click()
  await expect(review.getByTestId('question-answered')).toHaveCount(1)
  await expect(visual.locator('[data-question="scenic-no-vqo"]')).toHaveCount(0)
  await mackenzie.getByRole('button', { name: 'No', exact: true }).click()

  // A tile shows its part alone.
  await tiles.getByRole('button', { name: /^Rules not assessed/ }).click()
  await expect(review.locator('[data-worklist]')).toHaveCount(1)
  const gaps = review.locator('[data-worklist="not-assessed"]')
  await expect(gaps.getByTestId('review-date-gaps')).toContainText('not the same as not applying')
  await expect(gaps.locator('[data-gap^="bc.land-status@"]')).toContainText('No stored release holds 2014-09-17')
  await review.getByRole('button', { name: 'Show everything' }).click()

  // The Releases step says the same of the same instruments, and moves a case to the release that holds its date.
  // The review stays in view beside it.
  await page
    .getByRole('tab', { name: /Releases/ })
    .first()
    .click()
  const pane = page.getByTestId('legal-review-releases')
  const instrumentCount = new Set(profile.blockReleases.map((release) => release.split('@')[0])).size
  await expect(pane.getByTestId('case-releases-summary')).toContainText(
    new RegExp(`\\d+ of ${instrumentCount} instruments read on this date · \\d+ rules not assessed`),
  )
  await expect(pane.locator('[data-instrument="bc.fppr-reporting"]')).toHaveAttribute('data-coverage', 'covered')
  await expect(pane.locator('[data-instrument="bc.land-status"]')).toHaveAttribute('data-coverage', 'before')
  const fppr = pane.locator('[data-instrument="bc.fppr"]')
  await expect(fppr).toHaveAttribute('data-coverage', 'covered')
  await fppr.getByRole('button', { name: /^All \d+ releases/ }).click()
  await fppr.getByRole('button', { name: 'Use BC Forest Planning and Practices Regulation 1.3.0' }).click()
  await expect(fppr).toHaveAttribute('data-coverage', 'other')
  expect(await count(/^Raised for review/)).toBe(0)
  await fppr.getByRole('button', { name: /^Read it on release 1\.3\.2014063001/ }).click()
  await expect(fppr).toHaveAttribute('data-coverage', 'covered')
  expect(await count(/^Raised for review/)).toBe(1)
})

test('a review dated after the last check is assessed as assumed unchanged, and says so', async ({ page }) => {
  await page.goto('/dev/forestry/legal-review?scenario=dry-creek')
  const review = page.getByTestId('legal-review-case')
  const date = review.getByLabel('Legal assessment date', { exact: true })
  await date.fill('2031-01-01')
  await expect(review.getByTestId('review-assumption')).toContainText('Assumes the law has not changed')
  await expect(review.getByRole('button', { name: /^Rules not assessed on this date: 0\./ })).toBeVisible()
  await date.fill('1999-01-01')
  await expect(review.getByTestId('review-assumption')).toHaveCount(0)
  await expect(review.getByTestId('review-date-gaps')).toBeVisible()
})
