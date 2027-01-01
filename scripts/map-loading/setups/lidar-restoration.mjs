import { Buffer } from 'node:buffer'
import process from 'node:process'
import { fileURLToPath, URL } from 'node:url'
import { encode } from 'fast-png'

// Exercise the case with no symbol layers to put imagery under. This style
// would cover the result when switching basemaps without explicit anchors.
export async function beforeMap({ page }) {
  const data = new Uint8Array(256 * 256 * 4).fill(245)
  const pixels = Buffer.from(encode({ width: 256, height: 256, channels: 4, data }))
  await page.route('https://basemaps.cartocdn.com/**', (r) =>
    r.fulfill({ json: { version: 8, sources: {}, layers: [] } }),
  )
  await page.route('https://services.arcgisonline.com/**', (r) => r.fulfill({ contentType: 'image/png', body: pixels }))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'Run restoration metrics' }).waitFor({ timeout: 90_000 })
}

export async function setup({ page }) {
  const file =
    process.env.PGMAPS_RESTORATION_LAZ ||
    fileURLToPath(new URL('../../../tests/fixtures/restoration-synthetic.laz', import.meta.url))
  // The result fits its own footprint. Reapply a requested camera afterwards.
  const view = process.argv.includes('--center')
    ? await page.evaluate(() => ({ center: globalThis.__m.getCenter().toArray(), zoom: globalThis.__m.getZoom() }))
    : undefined
  await page.getByLabel('LAS / LAZ tiles', { exact: true }).setInputFiles(file)
  await page.getByRole('button', { name: 'Run restoration metrics' }).click()
  await page.getByRole('button', { name: 'Map ground classes' }).click({ timeout: 120_000 })
  await page.waitForFunction(
    () => globalThis.__m.getLayer('restoration-raster') && globalThis.__m.isSourceLoaded('restoration-raster'),
  )
  await page.evaluate((view) => {
    const map = globalThis.__m
    map.jumpTo(view ?? { zoom: map.getZoom() + 2 })
    globalThis.__restorationSource = map.getSource('restoration-raster')
  }, view)
  return { layers: ['restoration-raster'] }
}

function switchBase(name, satellite) {
  return {
    name,
    holdMs: 400,
    async run({ page }) {
      await page.getByRole('button', { name: 'Basemap' }).click()
      await page.getByRole('radio', { name: satellite ? /Satellite/ : /Map/ }).check()
      await page.keyboard.press('Escape')
      await page.waitForFunction((satellite) => {
        const map = globalThis.__m
        const order = map.getLayersOrder()
        const image = order.indexOf('restoration-raster')
        const photo = order.findIndex((id) => id.startsWith('raster-layer-'))
        if (map.getSource('restoration-raster') !== globalThis.__restorationSource)
          throw Error('Switching the basemap replaced the terrain raster')
        return image >= 0 && (satellite ? photo >= 0 && photo < image : photo < 0)
      }, satellite)
    },
  }
}

export const actions = [switchBase('satellite', true), switchBase('map', false), switchBase('second-satellite', true)]
