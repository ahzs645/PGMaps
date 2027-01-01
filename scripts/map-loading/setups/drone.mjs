// Run on /dev/drone with --layer-prefix drone-base --host services.arcgisonline.com.
// Fixed tiles let us measure the layer swap independently of a public server's cache.
import { encode } from 'fast-png'

const tile = (colour) =>
  Buffer.from(encode({ width: 256, height: 256, channels: 3, data: new Uint8Array(256 * 256 * 3).fill(colour) }))
const street = tile(180)
const satellite = tile(80)

export async function beforeMap({ page }) {
  await page.route('https://**/*', async (route) => {
    const { hostname, pathname } = new URL(route.request().url())
    if (hostname === 'services.arcgisonline.com') {
      const aerial = pathname.includes('World_Imagery')
      if (aerial) await page.waitForTimeout(250)
      return route.fulfill({ contentType: 'image/png', body: aerial ? satellite : street })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
  })
}

export async function setup({ page }) {
  await page.getByRole('button', { name: 'Off', exact: true }).click()
}

export const actions = [
  {
    name: 'change-map',
    run: ({ page }) => page.getByRole('button', { name: 'Satellite', exact: true }).click(),
    holdMs: 2500,
  },
]
