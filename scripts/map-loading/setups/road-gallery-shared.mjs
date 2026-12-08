/* global document */
// Steps the road plan's gallery setups share: add a layer from the gallery, open its settings, change a style or a
// tile layer's pick. Not a setup on its own.

export async function addGalleryLayer(page, search, label) {
  await page.waitForFunction(
    () => document.querySelector('[data-testid="road-map-ready"]')?.getAttribute('data-ready') === 'true',
    null,
    { timeout: 120_000 },
  )
  const ribbon = page.getByRole('region', { name: 'Command ribbon' })
  await ribbon.getByRole('tablist', { name: 'Ribbon tabs' }).getByRole('tab', { name: 'View', exact: true }).click()
  await ribbon.getByRole('button', { name: 'Layer gallery', exact: true }).click()
  const dialog = page.getByTestId('layer-gallery-dialog')
  await dialog.getByTestId('layer-gallery-search').fill(search)
  await dialog.getByRole('button', { name: `Add ${label} to the map` }).click()
  await page.keyboard.press('Escape')
  // The layer's settings are under its row in the Layers list, which the gallery opened beside the plan.
  await page.getByTestId('road-gallery-layers').getByRole('button', { name: label, exact: true }).click()
  await page.waitForTimeout(500)
}

/** Picks option `index` of the layer's `select`-th dropdown (its style, or a tile layer's choice). */
export async function chooseGalleryStyle(page, id, index, select = 0) {
  await page.getByTestId(`gallery-settings-${id}`).locator('[data-select-trigger]').nth(select).click()
  const list = page.getByRole('listbox').last()
  await list.waitFor()
  await list.getByRole('option').nth(index).click()
  await list.waitFor({ state: 'hidden' })
}
