import { Buffer } from 'node:buffer'
import { zipSync, strToU8 } from 'fflate'
import { encode } from 'fast-png'

export { beforeMap } from './mmgis-kml.mjs'

function response(version) {
  const data = new Uint8Array(64 * 64 * 4)
  for (let i = 0; i < 64 * 64; i++) {
    const stripe = ((i % 64) + Math.floor(i / 64)) % 4 ? 0 : 30
    data.set(version === 1 ? [36, 104 + stripe, 148, 255] : [32, 136 + stripe, 99, 255], i * 4)
  }
  return Buffer.from(
    zipSync({
      'doc.kml': strToU8(
        '<kml><NetworkLink><name>Coverage</name><Region><LatLonAltBox><north>61</north><south>47</south><west>-132</west><east>-114</east></LatLonAltBox></Region><Link><href>tile.kml</href></Link></NetworkLink></kml>',
      ),
      'tile.kml': strToU8(
        `<kml><GroundOverlay><name>Sheet ${version}</name><Icon><href>sheet.png</href></Icon><LatLonBox><north>61</north><south>47</south><west>-132</west><east>-114</east></LatLonBox></GroundOverlay></kml>`,
      ),
      'sheet.png': encode({ width: 64, height: 64, channels: 4, data }),
    }),
  )
}

export async function setup({ page }) {
  let version = 0
  await page.route('https://example.invalid/sheets.kmz', async (route) => {
    if (version) await page.waitForTimeout(350)
    await route.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: response(++version) })
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
  await click('Earth')
  await page.getByLabel('Choose Earth documents').setInputFiles({
    name: 'sheets.kml',
    mimeType: 'application/vnd.google-earth.kml+xml',
    buffer: Buffer.from(
      '<kml><NetworkLink><name>Survey</name><Link><href>https://example.invalid/sheets.kmz</href></Link></NetworkLink></kml>',
    ),
  })
  await page.evaluate(() => globalThis.__m.jumpTo({ center: [-122.8, 53.9], zoom: 10 }))
  await click('Inspect Survey')
  await click('Load HTTPS link')
  await page.getByRole('button', { name: 'Inspect Sheet 1' }).waitFor()
  await page.waitForFunction(() => Object.values(globalThis.__m.getStyle().sources).some((s) => s.type === 'image'))
  return {
    layers: await page.evaluate(() => {
      const style = globalThis.__m.getStyle()
      return style.layers.filter((l) => style.sources[l.source]?.type === 'image').map((l) => l.id)
    }),
  }
}
export const actions = [
  {
    name: 'refresh',
    run: async ({ page }) => {
      await page.getByRole('button', { name: 'Refresh link', exact: true }).click()
      await page.getByRole('button', { name: 'Inspect Sheet 2' }).waitFor()
      await page.waitForTimeout(600)
    },
  },
]
