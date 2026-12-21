/* global window, fetch, process, setTimeout */
// The native index uses one polygon source. Exercise a sequence of weight edits on that same geometry.
export async function setup({ page }) {
  await page.evaluate(async (baseline) => {
    const { withBase } = await import('/src/lib/dataUrl.ts')
    const { indexPaint } = await import('/src/lib/mapApps/projectScene.ts')
    const { getScoreColor } = await import('/src/maps/scorebuilder/constants/palettes.ts')
    const data = await (await fetch(withBase('/data/census/prince_george_da.geo.json'))).json()
    const map = window.__m
    map.jumpTo({ center: [-122.75, 53.914], zoom: 11 })
    map.addSource('index-regions', { type: 'geojson', data })
    // Deterministic test values span each legend break. Model-to-web parity is tested independently.
    window.reweight = (step) => {
      const values = Object.fromEntries(
        data.features.map(({ properties: p }, i) => [p.id, { color: getScoreColor((i + step * 10) % 101) }]),
      )
      const fill = baseline ? '#43a2ca' : indexPaint('id', values)
      if (!map.getLayer('index-fill'))
        map.addLayer({
          id: 'index-fill',
          source: 'index-regions',
          type: 'fill',
          paint: { 'fill-color': fill, 'fill-opacity': 0.77 },
        })
      else map.setPaintProperty('index-fill', 'fill-color', fill)
    }
    window.reweight(0)
  }, process.env.PGMAPS_INDEX_BASELINE === '1')
}
export const actions = [
  {
    name: 'change-weights',
    holdMs: 1400,
    async run({ page }) {
      await page.evaluate(() => [1, 2, 3, 4, 5].forEach((step, i) => setTimeout(() => window.reweight(step), i * 125)))
    },
  },
]
