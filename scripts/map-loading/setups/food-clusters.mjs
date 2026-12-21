// /foodmap --map ':is([aria-label="Open restaurant roulette"],.maplibregl-map)' --layer-prefix pie-cluster-points-
// The first selector reaches the shared map ref through the host, the second contains its canvas.
// --no-isolate --host restaurant --width 390 --height 844 --center -122.764593,53.909784 --zoom 12
// The browser draws the coloured rings as SVG markers above the map canvas.
export async function setup({ page }) {
  if (process.env.PGMAPS_FOOD_DARK === '1') {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html.dark').waitFor()
  }
  await page.locator('.maplibregl-marker svg path').first().waitFor({ state: 'visible' })
}
