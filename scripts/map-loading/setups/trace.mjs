// Measure the two GeoJSON overlays, whose layer IDs are assigned by GeoToolkit.
export async function setup({ page }) {
  const key = new URL(page.url()).searchParams.has('load') ? 'trace-journey' : 'trace-collection'
  await page.waitForFunction((key) => {
    const map = window.__m
    return map.getSource('circle-shared-' + key) && !!map.getSource('line-shared-' + key)
  }, key)
  return {
    layers: await page.evaluate(
      (key) =>
        window.__m
          .getStyle()
          .layers.filter(
            (layer) =>
              ['circle-shared-' + key, 'line-shared-' + key].includes(layer.source) && layer.id.includes('-layer-'),
          )
          .map((layer) => layer.id),
      key,
    ),
  }
}
