/* global document */
// The block planner's layer gallery: the forest inventory (VRI) read from DataBC's WMS, added from the map's Layers
// pane, then changes of style (hand-offs between two styles that both fill the view).
//   --url 'http://127.0.0.1:42320/dev/forestry/block-planning?interface=guided'
//   --map '[data-testid="block-planning-map"] .maplibregl-map' --center -122.8,53.97 --zoom 13
//   --layer planning-gallery-vri --layer planning-gallery-vri-handoff --host openmaps.gov.bc.ca
export async function setup({ page }) {
  await page.waitForFunction(
    () => !!document.querySelector('[data-testid="block-planning-map"] .maplibregl-canvas'),
    null,
    { timeout: 120_000 },
  )
  await page.waitForTimeout(3000)
  await page.getByTestId('block-planning-layers-button').click()
  const pane = page.getByTestId('block-planning-layers')
  await pane.getByTestId('block-planning-gallery-add').click()
  const dialog = page.getByTestId('layer-gallery-dialog')
  await dialog.getByTestId('layer-gallery-search').fill('VRI')
  await dialog.getByRole('button', { name: 'Add Forest inventory (VRI rank 1) to the map' }).click()
  await page.keyboard.press('Escape')
  await pane
    .locator('[data-gallery-layer="vri"]')
    .getByRole('button', { name: /^Forest inventory \(VRI rank 1\)/ })
    .first()
    .click()
  // The legend sits under the middle of the narrow map, where the drag starts: fold it out of the way.
  await page.getByTestId('block-planning-map').getByRole('button', { name: 'Collapse legend' }).click()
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
