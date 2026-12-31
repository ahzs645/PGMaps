/* global document */
// The road plan's layer gallery: the forest inventory (VRI) read from DataBC's WMS, then changes of style
// (hand-offs between two styles that both fill the view; an outlines-only style reads as empty).
//   --url 'http://127.0.0.1:42320/dev/forestry/road-design?interface=ribbon&example=training'
//   --map '[data-testid="road-plan-view"] .maplibregl-map' --center -122.6,54.0 --zoom 13
//   --layer road-gallery-vri --layer road-gallery-vri-handoff --host openmaps.gov.bc.ca
export async function setup({ page }) {
  await page.waitForFunction(
    () => document.querySelector('[data-testid="road-map-ready"]')?.getAttribute('data-ready') === 'true',
    null,
    { timeout: 120_000 },
  )
  const ribbon = page.getByRole('region', { name: 'Command ribbon' })
  await ribbon.getByRole('tablist', { name: 'Ribbon tabs' }).getByRole('tab', { name: 'View', exact: true }).click()
  await ribbon.getByRole('button', { name: 'Layer gallery', exact: true }).click()
  const dialog = page.getByTestId('layer-gallery-dialog')
  await dialog.getByTestId('layer-gallery-search').fill('VRI')
  await dialog.getByRole('button', { name: 'Add Forest inventory (VRI rank 1) to the map' }).click()
  await page.keyboard.press('Escape')
  // The layer's settings are under its row in the Layers list, which the gallery opened beside the plan.
  await page
    .getByTestId('road-gallery-layers')
    .locator('[data-gallery-layer="vri"]')
    .getByRole('button', { name: 'Forest inventory (VRI rank 1)', exact: true })
    .click()
  await page.waitForTimeout(500)
}

const chooseStyle = async (page, index) => {
  await page.getByTestId('gallery-settings-vri').locator('[data-select-trigger]').first().click()
  const list = page.getByRole('listbox').last()
  await list.waitFor()
  await list.getByRole('option').nth(index).click()
  await list.waitFor({ state: 'hidden' })
}

export const actions = [
  { name: 'height', run: ({ page }) => chooseStyle(page, 1), holdMs: 4500 },
  { name: 'age', run: ({ page }) => chooseStyle(page, 0), holdMs: 4500 },
]
