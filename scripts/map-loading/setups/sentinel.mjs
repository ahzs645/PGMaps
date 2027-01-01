import process from 'node:process'

// Compare the local 27 Jun 2021 image on Area before (PGMAPS_SENTINEL_BASELINE=1)
// and after selecting a saved polygon, using identical Prince George camera / gestures.
// PGMAPS_SENTINEL_POLYGON=1 follows the actual selection, using a tighter camera
// so the entire gesture stays inside the saved polygon.
export async function beforeMap({ page }) {
  const button = (name) => page.getByRole('button', { name, exact: true }).first()
  await button('Area').click()
  if (process.env.PGMAPS_SENTINEL_BASELINE) await button('Draw polygon').waitFor()
  else {
    await button('Fire area').click()
    await button('Edit polygon').waitFor()
  }
}

export async function setup({ page }) {
  const polygon = Boolean(process.env.PGMAPS_SENTINEL_POLYGON)
  await page.evaluate((polygon) => {
    globalThis.__m.jumpTo({ center: [-122.305, 53.642], zoom: polygon ? 17.8 : 14, pitch: 0, bearing: 0 })
  }, polygon)
  const layer = await page.waitForFunction((polygon) => {
    const map = globalThis.__m
    const { layers, sources } = map.getStyle()
    return layers.find(({ type, source }) => {
      if (polygon)
        return type === 'fill' && sources[source]?.data?.features?.[0]?.geometry?.coordinates?.[0]?.[0]?.[0] === -122.31
      return (
        type === 'raster' && sources[source]?.type === 'image' && sources[source].coordinates?.[0]?.[0] === -122.3800818
      )
    })?.id
  }, polygon)
  return { layers: [await layer.jsonValue()] }
}
