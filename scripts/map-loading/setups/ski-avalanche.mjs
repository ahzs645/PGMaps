// The Avalanche Canada forecast overlay on /dev/ski-hills, switched on through the Layers panel.
// The layer is a static GeoJSON layer (forecast areas fetched once from Avalanche Canada), so the
// measurement follows it through the camera gestures only; switching it on is the page's own work.
//
//   node scripts/map-loading/measure.mjs --url 'http://127.0.0.1:42741/dev/ski-hills?hill=revelstoke' \
//     --layer ski-avalanche-fill --layer ski-avalanche-line \
//     --center -118.1195,50.9630 --zoom 12 --setup scripts/map-loading/setups/ski-avalanche.mjs --label after
export async function setup({ page, findMap }) {
  await findMap()
  await page.waitForFunction(() => !!window.__m?.getLayer('ski-areas'), null, { timeout: 60_000 })
  await page.click('[data-map-layers-control] button[aria-label="Layers"]')
  await page.click('[data-overlay="avalanche"] input')
  await page.waitForFunction(() => !!window.__m?.getLayer('ski-avalanche-fill'), null, { timeout: 60_000 })
  await page.keyboard.press('Escape')
  // The open legend sits under the drag's starting point; the measure script expects a clear map.
  const collapse = page.locator('button[aria-label="Collapse legend"]')
  if (await collapse.count()) await collapse.first().click()
  await page.waitForTimeout(1500)
}
