import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'block', viewport: { width: 1000, height: 700 } })
test.setTimeout(60_000)

// Opened by a click, the button holds the focus. A press on a label then took it to the page's <main>, which closed the
// panel before the click reached the label's input: nothing was chosen. A hover alone does not show it.
test('a press on a label in the Layers panel chooses it and leaves the panel open', async ({ page, baseURL }) => {
  await page.route('https://**', (route) => {
    const url = new URL(route.request().url())
    if (baseURL && url.origin === new URL(baseURL).origin) return route.continue()
    if (url.hostname === 'basemaps.cartocdn.com')
      return route.fulfill({
        json: { version: 8, sources: {}, layers: [], glyphs: 'https://x.invalid/{fontstack}/{range}.pbf' },
      })
    return route.abort()
  })
  await page.goto('/dev/ski-hills?hill=hart&view=2d')
  const control = page.locator('[data-map-layers-control]')
  const button = control.getByRole('button', { name: 'Layers' })
  await button.click()
  await expect(button).toBeFocused()

  for (const words of ['Satellite', 'Map']) {
    await control.locator('label[data-basemap]').getByText(words, { exact: true }).click()
    await expect(control.getByRole('radio', { name: words, exact: words === 'Map' })).toBeChecked()
    await expect(control).toHaveAttribute('data-state', 'open')
  }
  await control.getByText('Night', { exact: true }).click()
  await expect(control.getByRole('radio', { name: 'Night' })).toBeChecked()
  await expect(control).toHaveAttribute('data-state', 'open')

  await page.keyboard.press('Escape')
  await expect(control).toHaveAttribute('data-state', 'closed')
  await expect(button).toBeFocused()
})
