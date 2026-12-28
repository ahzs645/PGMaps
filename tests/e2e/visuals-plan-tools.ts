import { expect, type Page } from '@playwright/test'

/**
 * Puts a tool on the visual-quality plan map in hand: its own button in the map's stack, or, where the map is too
 * short for the whole stack (`MapControlOverflow`), its row in *More map tools* under the same name. The steps panel
 * does not repeat the map's tools, so on a phone the sheet is lowered to reach them.
 */
export async function takePlanTool(page: Page, name: string) {
  // On a phone the steps sheet covers the plan: it comes down first, as a person swipes it down to reach the map.
  await lowerSheet(page)
  const plan = page.getByTestId('visuals-plan-map')
  const button = plan.getByRole('button', { name, exact: true })
  if (await button.count()) {
    await button.click()
    return
  }
  await plan.getByRole('button', { name: 'More map tools', exact: true }).click()
  const row = page.getByRole('menu', { name: 'More map tools' }).getByRole('menuitemcheckbox', { name, exact: true })
  await expect(row).toBeVisible()
  await row.click()
}

export const sheetHandle = (page: Page) => page.locator('[data-map-mobile-sheet-handle]')

/** On a phone the sheet covers the map: lower it to its peek, as a swipe down does. */
export async function lowerSheet(page: Page) {
  const handle = sheetHandle(page)
  if (!(await handle.isVisible())) return
  if ((await handle.getAttribute('aria-valuenow')) === '0') return
  const sheetTop = () =>
    page.evaluate(() => document.querySelector('[data-map-mobile-sheet="true"]')!.getBoundingClientRect().top)
  await expect(async () => {
    await handle.focus()
    await page.keyboard.press('Home')
    await expect(handle).toHaveAttribute('aria-valuenow', '0')
    // Down to its peek, not caught part way by a snap the page asked for as a tool closed.
    expect(await sheetTop()).toBeGreaterThan(page.viewportSize()!.height - 120)
  }).toPass({ timeout: 15_000 })
  await settled(page)
}

/** Waits out the sheet's slide and the stack's refold: the sheet's top and the More button hold still. */
export async function settled(page: Page) {
  let last = ''
  await expect
    .poll(async () => {
      const now = await page.evaluate(() =>
        JSON.stringify([
          Math.round(document.querySelector('[data-map-mobile-sheet="true"]')?.getBoundingClientRect().top ?? 0),
          document.querySelector('[data-map-control-overflow]')?.getAttribute('data-folded') ?? '',
          document.querySelector('[data-map-control-overflow]')?.childElementCount ?? 0,
        ]),
      )
      const still = now === last
      last = now
      return still
    })
    .toBe(true)
}
