import { test, expect, type Locator, type Page } from '@playwright/test'
import { openReviewView } from './review-views'

/** Step 5 in the Ribbon, its panel docked beside the views; the sample is opened from Guided mode's start. */
async function openReview(page: Page) {
  await page.goto('/dev/forestry/block-planning?interface=guided')
  await page.getByTestId('block-planning-start').getByRole('button', { name: 'Open the sample' }).click()
  await expect(page.getByTestId('block-planning-trend')).toBeVisible({ timeout: 30_000 })
  // The planner batches writes: the plan is stored before the page is opened again.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const open = indexedDB.open('pgmaps-block-planning')
            open.onerror = () => reject(open.error)
            open.onsuccess = () => {
              const read = open.result.transaction('plans').objectStore('plans').get('current')
              read.onsuccess = () => {
                open.result.close()
                resolve(read.result?.blocks?.length ?? 0)
              }
            }
          }),
      ),
    )
    .toBeGreaterThan(0)
  await page.goto('/dev/forestry/block-planning?interface=ribbon')
  await page.getByRole('tab', { name: 'Review', exact: true }).first().click()
  const summary = page.getByTestId('block-planning-review-summary')
  if (!(await summary.isVisible()))
    await page
      .getByRole('button', { name: /^(Review|Open review)/ })
      .last()
      .click()
  await expect(summary).toBeVisible()
}

const edges = (of: Locator) =>
  of.evaluateAll((all) =>
    all
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0)
      .map((r) => ({ left: Math.round(r.left), right: Math.round(r.right), bottom: Math.round(r.bottom) })),
  )

test('an answer pressed on the decision flow is the review’s own, and settles what follows from it', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openReview(page)
  await openReviewView(page, 'Questions')
  const review = page.getByTestId('block-planning-block-review')
  const settled = review.getByRole('button', { name: /^Settled by your other answers/ })
  await expect(settled).toHaveCount(0)
  await review.getByRole('button', { name: 'Answer as a decision flow' }).click()

  const flow = page.getByTestId('decision-flow')
  await flow.getByRole('combobox').first().click()
  await page.getByRole('option', { name: /Forest operations plan for the block/ }).click()
  const chart = flow.getByTestId('decision-flowchart')
  await expect(chart).toContainText('forest landscape area')
  await chart.getByRole('button', { name: 'Answer: No', exact: true }).click()
  await expect(flow.getByTestId('flow-finished')).toBeVisible()
  await expect(flow.getByTestId('flow-status')).toContainText('not raised')

  await page.keyboard.press('Escape')
  await expect(flow).toHaveCount(0)
  await settled.click()
  const followed = review.getByTestId('followed-question')
  await expect(followed.first()).toContainText('Follows from:')
  const count = await followed.count()
  await followed.first().getByRole('button', { name: 'Answer it myself' }).click()
  await expect(followed).toHaveCount(count - 1)
})

test('the review panel ends level with the panels beside it, with one gap between them', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await openReview(page)
  // The docked panel slides in, so its place is read until it rests.
  await expect(async () => {
    const [pane] = await edges(page.locator('.lp-task-pane'))
    const panels = await edges(page.locator('.lp-canvas-body section.rounded-xl'))
    expect(panels.length).toBeGreaterThan(1)
    for (const panel of panels) expect(panel.bottom).toBe(pane.bottom)
    expect(pane.bottom).toBeLessThan(900)
    const lefts = [...panels, pane].sort((a, b) => a.left - b.left)
    expect(new Set(lefts.slice(1).map((p, i) => p.left - lefts[i].right)).size).toBe(1)
  }).toPass({ timeout: 10_000 })
})

test('on a phone the panels keep only a narrow side margin', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/dev/forestry/legal-review')
  const panels = page.locator('.lp-canvas-body section.rounded-xl')
  await expect(panels.first()).toBeVisible()
  const [panel] = await edges(panels)
  expect(panel.left).toBeLessThanOrEqual(8)
  expect(390 - panel.right).toBeLessThanOrEqual(8)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
