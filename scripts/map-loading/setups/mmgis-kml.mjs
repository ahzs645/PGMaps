import { Buffer } from 'node:buffer'
// The same polygon through the old vector importer and the Earth document viewer.
export async function beforeMap({ page }) {
  await page.route('https://basemaps.cartocdn.com/**', (route) =>
    route.fulfill({
      json: {
        version: 8,
        sources: {},
        layers: [{ id: 'base', type: 'background', paint: { 'background-color': '#e2e9e5' } }],
      },
    }),
  )
}
export async function setup({ page }) {
  const before = await page.evaluate(() => globalThis.__m.getLayersOrder())
  await page.getByRole('button', { name: 'Add data', exact: true }).first().click()
  await page.getByLabel('Choose files to upload').setInputFiles({
    name: 'area.kml',
    mimeType: 'application/vnd.google-earth.kml+xml',
    buffer: Buffer.from(
      '<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Area</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-126,52 -119,52 -119,56 -126,56 -126,52</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>',
    ),
  })
  await page.waitForFunction(
    (ids) =>
      globalThis.__m.getLayersOrder().some((id) => !ids.includes(id) && globalThis.__m.getLayer(id).type === 'fill'),
    before,
  )
  await page.evaluate(() => globalThis.__m.jumpTo({ center: [-122.8, 53.9], zoom: 10 }))
  return {
    layers: await page.evaluate(
      (ids) =>
        globalThis.__m
          .getLayersOrder()
          .filter((id) => !ids.includes(id) && globalThis.__m.getLayer(id).type === 'fill'),
      before,
    ),
  }
}
