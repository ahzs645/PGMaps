// /dev/cambio has a wide hit target sharing the stream geometry. Follow the coloured strokes alone.
export async function setup({ page }) {
  await page
    .getByText(/[1-9][\d,]* segments/)
    .first()
    .waitFor({ timeout: 60_000 })
  const layers = await page.evaluate(() =>
    window.__m
      .getStyle()
      .layers.filter((layer) => layer.id.startsWith('line-layer-') && layer.paint?.['line-opacity'] === 0.95)
      .map((layer) => layer.id),
  )
  if (!layers.length) throw new Error('No stream layer')
  return { layers }
}
