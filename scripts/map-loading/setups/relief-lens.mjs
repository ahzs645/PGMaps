// The relief lens page (`MapRelief` on Mapterhorn's DEM) with the relief over the whole map. The actions
// change the view, the light, the contrast and the red-cyan picture, each a new source handed over
// (`relief` ↔ `relief-handoff`).
//
//   node scripts/map-loading/measure.mjs \
//     --url 'http://127.0.0.1:42731/dev/relief-lens?relief=v:multi-hillshade;hold:1;m:map&lng=-122.767&lat=53.9285&z=14.4' \
//     --layer relief --layer relief-handoff --host tiles.mapterhorn.com \
//     --center -122.767,53.9285 --zoom 14.4 --setup scripts/map-loading/setups/relief-lens.mjs --label after
//
// `hold:1` keeps one contrast, so what is measured is the tiles and not the automatic contrast's redraws;
// leave it out to see those.
/* global window */
export async function setup({ page, findMap }) {
  await findMap()
  await page.waitForFunction(() => !!window.__m.getLayer('relief'), null, { timeout: 60_000 })
  await page.waitForTimeout(3000)
}

/** Waits for the hand-off to finish: one relief layer left. */
async function settled(page) {
  await page.waitForTimeout(400)
  await page.waitForFunction(
    () => window.__m.getLayersOrder().filter((id) => id.startsWith('relief')).length === 1,
    null,
    { timeout: 30_000, polling: 100 },
  )
}
const press = (name, key) => ({
  name,
  holdMs: 2500,
  async run({ page }) {
    const box = await page.locator('.maplibregl-canvas').first().boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.keyboard.press(key)
    await settled(page)
  },
})

export const actions = [press('view-combined', '1'), press('view-hillshade', '6'), press('light-flipped', 'l')]
