import { test, expect } from '@playwright/test'

test('scale units and style follow the user to another map', async ({ page }) => {
  await page.setViewportSize({ width: 1260, height: 784 })
  await page.goto('/foodmap')
  const button = page.getByRole('button', { name: /^Map scale, / }).first()
  const item = (name: string) => page.getByRole('menuitemradio', { name, exact: true })
  await button.click({ button: 'right' })
  const menu = page.getByRole('menu', { name: /^Map scale, / })
  await expect(menu.getByText('Units', { exact: true })).toBeVisible()
  await expect(menu.getByText('Design', { exact: true })).toBeVisible()
  await expect(item('Line').locator('span[aria-hidden] > span')).toBeVisible()
  await expect(item('Alternating blocks').locator('span[aria-hidden] > span > span')).toHaveCount(4)
  await item('Imperial').click()
  await expect(button).toHaveText(/ (ft|mi)$/)
  await button.click()
  await item('Alternating blocks').click()
  await button.press('Enter')
  await item('Metric and imperial').click()
  await page.goto('/explorer')
  await expect(button).toHaveText(/m · .* (ft|mi)$/)
  await button.click()
  await expect(item('Alternating blocks')).toHaveAttribute('aria-checked', 'true')
  await item('Nautical').click()
  await expect(button).toHaveText(/ nmi$/)
})

test.describe('phone scale', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, colorScheme: 'dark' })

  test('the phone menu shows both designs with complete labels', async ({ page }) => {
    await page.goto('/foodmap')
    const scale = page.getByRole('button', { name: /^Map scale, / }).first()
    await scale.tap()
    const blocks = page.getByRole('menuitemradio', { name: 'Alternating blocks' })
    await expect(blocks).toBeInViewport({ ratio: 1 })
    expect(
      await blocks.getByText('Alternating blocks').evaluate((label) => label.scrollWidth <= label.clientWidth),
    ).toBe(true)
    await blocks.tap()
    await scale.tap()
    await expect(blocks).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('menuitemradio', { name: 'Metric', exact: true })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })
})
