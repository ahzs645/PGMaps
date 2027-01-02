// Public planning label positions must survive a camera move without another catalogue read.
export async function setup({ page }) {
  await page.waitForFunction(() => document.querySelector('[aria-label="Find a road or label"]'))
  const layers = await page.evaluate(() => {
    const style = window.__m.getStyle()
    return style.layers
      .filter(
        ({ id, source }) =>
          id.startsWith('circle-layer-') && style.sources[source]?.data?.features?.[0]?.properties?.category != null,
      )
      .map(({ id }) => id)
  })
  if (!layers.length) throw Error('No road radio label layer')
  return { layers }
}
