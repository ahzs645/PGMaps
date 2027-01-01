// Both the intersections baseline and active travel use a single survey layer.
export async function setup({ page, findMap }) {
  await findMap()
  await page.waitForFunction(() => globalThis.__m.getLayersOrder().some((id) => id.startsWith('circle-layer-')))
  return {
    layers: await page.evaluate(() => globalThis.__m.getLayersOrder().filter((id) => id.startsWith('circle-layer-'))),
  }
}
