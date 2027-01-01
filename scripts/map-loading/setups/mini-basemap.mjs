// Compare the existing imagery source with the mini-app layer switcher on Explorer.
export async function setup({ page }) {
  if (process.env.PGMAPS_BASEMAP_BASELINE) {
    await page.evaluate(async () => {
      const { SATELLITE_TILES, SATELLITE_ATTRIBUTION } = await import('/src/components/ui/map-satellite-imagery.tsx')
      const map = window.__m
      map.addSource('mini-basemap', {
        type: 'raster',
        tiles: SATELLITE_TILES,
        tileSize: 256,
        maxzoom: 18,
        attribution: SATELLITE_ATTRIBUTION,
      })
      map.addLayer({ id: 'mini-basemap', type: 'raster', source: 'mini-basemap' })
    })
    return
  }
  await page.getByRole('button', { name: 'Map layers and appearance' }).first().click()
  await page.getByRole('button', { name: 'Satellite', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => window.__m.getLayer('mini-basemap'))
}
