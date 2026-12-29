// /dev/ski-hills (src/pages/DevSkiHills.tsx): the chairs, cabins and bars going round (SkiMovingLifts.tsx), on either map.
// MOVING=0 turns them off first, for the same page without them.
//
//   node scripts/map-loading/measure.mjs --url 'http://127.0.0.1:42320/dev/ski-hills?hill=revelstoke' \
//     --layer ski-carriers --setup scripts/map-loading/setups/ski-moving-lifts.mjs --label moving
export async function setup({ page, findMap }) {
  if (process.env.MOVING === '0') {
    await page.evaluate(() => localStorage.setItem('pgmaps-ski-hills-moving-lifts', '0'))
    await page.reload()
  }
  await findMap()
  const layer = process.env.MOVING === '0' ? 'ski-run' : 'ski-carriers'
  await page.waitForFunction((id) => !!window.__m?.getLayer(id), layer, { timeout: 60_000 })
  await page.waitForTimeout(3000)
}
export const actions = [{ name: 'at rest', run: async ({ page }) => page.waitForTimeout(4000), holdMs: 500 }]
