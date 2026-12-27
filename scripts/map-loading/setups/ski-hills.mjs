// /dev/ski-hills (src/pages/DevSkiHills.tsx): the hill opens in 3D with its relief and contours on.
// This turns the single trees on, which are off by default, and waits for the contours, whose layers follow a late import.
//
//   node scripts/map-loading/measure.mjs --url 'http://127.0.0.1:42320/dev/ski-hills' \
//     --layer ski-cover --layer ski-trees --layer ski-hillshade --layer ski-contours-major --layer ski-run --host tiles.mapterhorn.com \
//     --setup scripts/map-loading/setups/ski-hills.mjs --label after
export async function setup({ page, findMap }) {
  await findMap()
  await page.waitForFunction(() => !!window.__m?.getLayer('ski-contours-major'), null, { timeout: 60_000 })
  await page.getByTestId('ski-trees-toggle').click()
  await page.waitForFunction(() => !!window.__m?.getLayer('ski-trees'), null, { timeout: 60_000 })
}
