/* global document */
// The visual quality plan's layer gallery: the forest inventory (VRI) read from DataBC's WMS, added and styled from
// the plan's Layers pane, then changes of style (hand-offs between two styles that both fill the view).
//   --url 'http://127.0.0.1:42320/dev/forestry/visual-quality'
//   --map '[data-testid="visuals-plan-map"] .maplibregl-map' --center -122.65,53.93 --zoom 13
//   --layer visuals-gallery-vri --layer visuals-gallery-vri-handoff --host openmaps.gov.bc.ca
export async function setup({ page }) {
  await page.waitForFunction(
    () => !!document.querySelector('[data-testid="visuals-plan-map"] .maplibregl-canvas'),
    null,
    { timeout: 120_000 },
  )
  await page.waitForTimeout(3000)
  await page.getByTestId('visuals-plan-map').getByRole('button', { name: 'Layers', exact: true }).click()
  const pane = page.getByTestId('visuals-plan-layers')
  await pane.getByTestId('visuals-gallery-add').click()
  const dialog = page.getByTestId('layer-gallery-dialog')
  await dialog.getByTestId('layer-gallery-search').fill('VRI')
  await dialog.getByRole('button', { name: 'Add Forest inventory (VRI rank 1) to the map' }).click()
  await page.keyboard.press('Escape')
  // Its settings are under its row in the pane, which stays open beside the plan.
  await pane
    .locator('[data-gallery-layer="vri"]')
    .getByRole('button', { name: /^Forest inventory \(VRI rank 1\)/ })
    .first()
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
