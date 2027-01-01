import process from 'node:process'

// On /dev/lidar/buildings/ choose PGMAPS_LIDAR_LAYER=mesh, tiles, support or confidence.
// Mesh and tiles are sparse WebGL geometry. Measure their presence with --no-isolate.
// For the two ground layers set --center -122.8125,53.894 --zoom 17.
export async function setup({ page }) {
  const layer = process.env.PGMAPS_LIDAR_LAYER ?? 'confidence'
  if (layer === 'mesh') {
    const toggle = page.getByRole('checkbox', { name: /Show selected LoD2.2 mesh/ })
    await toggle.waitFor({ timeout: 120_000 })
    if (!(await toggle.isChecked())) await toggle.click()
    await page
      .getByRole('button', { name: /roof-\d+/ })
      .first()
      .click()
    await page.waitForFunction(() => !!globalThis.__m.getLayer('analysis-building-model'))
    return { layers: ['analysis-building-model'] }
  }
  if (layer === 'tiles') {
    await page.getByRole('button', { name: 'Preview 3D Tiles' }).click({ timeout: 120_000 })
    await page.getByText(/[1-9]\d* of \d+ tiles viewed/).waitFor({ timeout: 60_000 })
    // getStyle omits the interleaved custom layer. Read the actual drawing order.
    const layers = await page.evaluate(() =>
      globalThis.__m.getLayersOrder().filter((id) => id.startsWith('deck-layer-group-')),
    )
    if (!layers.length) throw Error('3D Tiles were decoded but no deck.gl group was attached')
    return { layers }
  }
  if (layer === 'support') {
    await page.getByRole('tab', { name: 'Map', exact: true }).click({ timeout: 120_000 })
    await page
      .getByText(/Distance to nearest ground cell|Ground interpolation distance/)
      .first()
      .click()
  } else if (layer === 'confidence') {
    await page.getByRole('tab', { name: 'Data', exact: true }).click({ timeout: 120_000 })
    await page.getByRole('button', { name: 'Map ground classes' }).click()
  } else throw Error('Unknown LiDAR layer')
  const id = 'analysis-' + layer
  await page.waitForFunction((id) => globalThis.__m.getLayoutProperty(id, 'visibility') === 'visible', id)
  return { layers: [id] }
}
