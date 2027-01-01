// The reach comes from a local network. Only the background needs CARTO.
export async function setup({ page }) {
  await page.getByRole('slider', { name: 'Drag to set walking time' }).waitFor()
  await page.waitForFunction(() => window.__m.getSource('line-shared-walk-streets'))
  return {
    layers: await page.evaluate(() =>
      window.__m
        .getStyle()
        .layers.filter((layer) => layer.source === 'line-shared-walk-streets')
        .map((layer) => layer.id),
    ),
  }
}
