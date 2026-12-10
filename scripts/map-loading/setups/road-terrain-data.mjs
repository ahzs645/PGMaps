// The road designer's Terrain rasters layer: a bare earth GeoTIFF of the person's own, picked from the
// computer and read by view window, then drawn as slope classes, a hillshade and shaded relief again.
//   MAP_LOADING_TERRAIN_FILE=<bare earth .tif> node scripts/map-loading/measure.mjs
//   --url 'http://127.0.0.1:42320/dev/forestry/road-design?interface=ribbon&example=training'
//   --map '[data-testid="road-plan-view"] .maplibregl-map'
//   --layer-prefix road-terrain-data- --setup scripts/map-loading/setups/road-terrain-data.mjs
// Adding a file fits the map to it; MAP_LOADING_TERRAIN_VIEW=<lon>,<lat>,<zoom> then sets the view the
// journey starts from, so a small file stays under the gestures. The file is never committed. It was
// measured on a 5 km cut-out of a LidarBC 1 m bare earth mosaic (EPSG:3153, a cloud-optimized GeoTIFF
// with five overviews).
export async function setup({ page }) {
  const file = process.env.MAP_LOADING_TERRAIN_FILE
  if (!file) throw Error('Set MAP_LOADING_TERRAIN_FILE to a bare earth GeoTIFF.')
  await page.waitForFunction(
    () => document.querySelector('[data-testid="road-map-ready"]')?.getAttribute('data-ready') === 'true',
    null,
    { timeout: 120_000 },
  )
  const ribbon = page.getByRole('region', { name: 'Command ribbon' })
  await ribbon.getByRole('tablist', { name: 'Ribbon tabs' }).getByRole('tab', { name: 'View', exact: true }).click()
  await ribbon.getByRole('button', { name: 'Terrain rasters', exact: true }).click()
  const card = page.getByTestId('road-terrain-data-panel')
  await card.getByLabel('Add GeoTIFF files').setInputFiles(file)
  await card.getByTestId('road-terrain-data-cells').waitFor({ timeout: 120_000 })
  await page.getByRole('button', { name: 'Fullscreen Plan · alignment & terrain', exact: true }).click()
  await page.waitForTimeout(500)
  const view = process.env.MAP_LOADING_TERRAIN_VIEW?.split(',').map(Number)
  if (view?.length === 3)
    await page.evaluate(([lon, lat, zoom]) => window.__m.jumpTo({ center: [lon, lat], zoom }), view)
  await page.waitForTimeout(1500)
}

const look =
  (value) =>
  async ({ page }) => {
    await page.getByTestId('road-terrain-data-panel').getByRole('combobox', { name: 'Draw as' }).click()
    await page.getByRole('listbox').last().locator(`[role="option"][data-value="${value}"]`).click()
  }

export const actions = ['slope', 'hillshade', 'relief'].map((value) => ({
  name: `look-${value}`,
  run: look(value),
  holdMs: 2500,
}))
