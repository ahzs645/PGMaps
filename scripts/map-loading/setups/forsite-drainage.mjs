// Omineca drainage. Measure the D8 pane and keep the other three visible in the screenshots.
export async function beforeMap({ page }) {
  await page.getByText('Download results', { exact: true }).first().waitFor({ timeout: 90000 })
  const maps = page.locator('.maplibregl-map')
  await maps.nth(3).waitFor()
  await maps.nth(1).evaluate((el) => el.setAttribute('data-d8-pane', ''))
  // Let the property finish fitting before the measurement applies its zoom.
  await page.waitForFunction(() => window.__findMap('[data-d8-pane]')?.getLayer('comparison-image'))
}
