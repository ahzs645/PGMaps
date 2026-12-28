import { expect, type Locator, type Page } from '@playwright/test'

/** Opens one part of the block planner's Step 5: it opens on *Summary*. */
export async function openReviewView(page: Page, name: 'Summary' | 'Questions' | 'Land' | 'Streams' | 'Records') {
  const tab = page.getByRole('tablist', { name: 'Parts of the review' }).getByRole('tab', { name, exact: true })
  await tab.click()
  await expect(tab).toHaveAttribute('aria-selected', 'true')
}

/** The block's questions as the complete record: every rule, by law, rather than what is left to do. */
export async function openAllRules(page: Page): Promise<Locator> {
  await openReviewView(page, 'Questions')
  const review = page.getByTestId('block-planning-block-review')
  await review.getByRole('button', { name: 'All rules, by law', exact: true }).click()
  return review
}
