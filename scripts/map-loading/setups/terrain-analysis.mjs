// The toolkit's terrain analysis tiles (`MapTerrainAnalysis`, Mapterhorn DEM) on /dev/ski-hills.
// No page draws the layer yet, so the setup mounts it on the page's map through
// `terrain-analysis-harness.tsx`, served by the same Vite server. It starts as `aspect` (every
// sector, so only flat ground is clear and the empty share means something). The actions change
// the kind and the filter, each a new source handed over (`terrain-analysis` ↔
// `terrain-analysis-handoff`), the opacity in place, and end on the sun: at a set time, then dragged
// through a morning.
//
//   node scripts/map-loading/measure.mjs --url 'http://127.0.0.1:42731/dev/ski-hills?hill=revelstoke' \
//     --layer terrain-analysis --layer terrain-analysis-handoff --host tiles.mapterhorn.com \
//     --center -118.12,50.97 --zoom 13 --setup scripts/map-loading/setups/terrain-analysis.mjs --label after
//
// The page opens the hill pitched in 3D; the setup lays the camera flat over the measured centre,
// so the pictures show tile edges. The DEM is read in a worker, whose fetches the page's resource
// timing does not list: the script's `requests` are MapLibre's own Mapterhorn reads (the hill's
// relief and contours). Every Mapterhorn request, the worker's included, is counted here from
// Playwright's network events and printed before each action.
/* global window, console, setTimeout */
const workerReads = { total: 0, shown: 0 }
const report = (name) => {
  console.error(
    `Mapterhorn requests (page and worker) before ${name}: ${workerReads.total - workerReads.shown} (total ${workerReads.total})`,
  )
  workerReads.shown = workerReads.total
}

const mount = (props) =>
  window.__m &&
  import('/scripts/map-loading/setups/terrain-analysis-harness.tsx').then((h) =>
    h.mountTerrainAnalysis(window.__m, props),
  )

export async function setup({ page, findMap }) {
  page.on('request', (request) => {
    if (request.url().includes('tiles.mapterhorn.com')) workerReads.total++
  })
  await findMap()
  await page.evaluate(mount, { kind: 'aspect', opacity: 0.8 })
  await page.waitForFunction(() => !!window.__m.getLayer('terrain-analysis'), null, { timeout: 60_000 })
  // After the page's own opening flight.
  await page.waitForTimeout(3000)
  await page.evaluate(() => window.__m.jumpTo({ pitch: 0, bearing: 0 }))
}

/** Waits for the hand-off to finish: one analysis layer left, the map idle. */
async function settled(page) {
  await page.waitForFunction(
    () => window.__m.getLayersOrder().filter((id) => id.startsWith('terrain-analysis')).length === 1,
    null,
    { timeout: 30_000, polling: 100 },
  )
}

export const actions = [
  {
    name: 'kind-slope',
    holdMs: 3000,
    async run({ page }) {
      report('kind-slope')
      await page.evaluate(mount, { kind: 'slope', opacity: 0.8 })
      await settled(page)
    },
  },
  {
    name: 'kind-elevation',
    holdMs: 3000,
    async run({ page }) {
      report('kind-elevation')
      await page.evaluate(mount, { kind: 'elevation', filter: { minElevation: 400, maxElevation: 2700 }, opacity: 0.8 })
      await settled(page)
    },
  },
  {
    name: 'filter-band',
    holdMs: 3000,
    async run({ page }) {
      report('filter-band')
      await page.evaluate(mount, { kind: 'elevation', filter: { minElevation: 0, maxElevation: 3000 }, opacity: 0.8 })
      await settled(page)
    },
  },
  {
    name: 'opacity',
    holdMs: 1500,
    async run({ page }) {
      await page.evaluate(mount, { kind: 'elevation', filter: { minElevation: 0, maxElevation: 3000 }, opacity: 0.5 })
    },
  },
  {
    name: 'kind-shade',
    holdMs: 3000,
    async run({ page }) {
      report('kind-shade')
      await page.evaluate(mount, { kind: 'shade', shadeTime: Date.UTC(2026, 11, 18, 21, 0), opacity: 0.8 })
      await settled(page)
    },
  },
  {
    // The sun's slider dragged from 13:00 to 09:45 in quarter hours, a step a frame, as a hand does.
    name: 'shade-drag',
    holdMs: 3000,
    async run({ page }) {
      report('shade-drag')
      for (let step = 1; step <= 13; step++) {
        await page.evaluate(mount, {
          kind: 'shade',
          shadeTime: Date.UTC(2026, 11, 18, 21, 0) - step * 15 * 60_000,
          opacity: 0.8,
        })
        await page.waitForTimeout(16)
      }
      const last = Date.now()
      await settled(page)
      console.error(`shade-drag: the last time was drawn ${Date.now() - last} ms after the last step`)
      setTimeout(() => report('the end'), 2500)
    },
  },
]
