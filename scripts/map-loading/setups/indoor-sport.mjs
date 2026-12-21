// Cross the same threshold over Building 14 to check its own exterior and cutaway.
export { actions } from './indoor-maps.mjs'

export async function setup({ page }) {
  await page.waitForFunction(() => globalThis.__m.getLayer('unbc-sport-roof') != null)
  await page.evaluate(() => {
    globalThis.__m.jumpTo({ center: [-122.81229, 53.88905], bearing: -17, pitch: 38, zoom: 16.1 })
  })
}
