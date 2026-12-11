// Exercise the phone's GeoJSON and fill expression on the web MapLibre renderer, using Explorer's map.
// Run /explorer with --width 390 --height 844 --layer map-areas --host /census/.
// PGMAPS_AREA_BASELINE=1 replays the original fixed-colour paint.
export async function setup({ page }) {
  await page.evaluate(async (baseline) => {
    const { withBase } = await import('/src/lib/dataUrl.ts')
    const { featuresFor } = await import('/src/lib/mapApps/places.ts')
    const { features } = await (await fetch(withBase('/data/census/prince_george_da.geo.json'))).json()
    const places = features.map(({ properties: p, geometry }) => ({
      title: p.id,
      layer: 'Census areas',
      geometry,
      detail: [],
      facts: { census: [p.population, p.households, p.dwellings] },
    }))
    const map = window.__m
    map.jumpTo({ center: [-122.75, 53.914], zoom: 11.6 })
    map.addSource('map-results', { type: 'geojson', data: featuresFor(places) })
    const { mapColours } = baseline ? {} : await import('/src/lib/mapApps/colours.ts')
    window.changeMeasure = (index) => {
      const paint = baseline
        ? ['get', 'color']
        : mapColours('census', places, { kind: 'census', ages: false, index }).paint
      if (map.getLayer('map-areas')) map.setPaintProperty('map-areas', 'fill-color', paint)
      else
        map.addLayer({
          id: 'map-areas',
          type: 'fill',
          source: 'map-results',
          paint: { 'fill-color': paint, 'fill-opacity': 0.58 },
        })
    }
    window.changeMeasure(0)
  }, process.env.PGMAPS_AREA_BASELINE === '1')
}
export const actions = [
  {
    name: 'measure-change',
    holdMs: 1200,
    async run({ page }) {
      await page.evaluate(() => {
        for (const [i, index] of [1, 2, 0, 2, 1].entries()) setTimeout(() => window.changeMeasure(index), i * 110)
      })
    },
  },
]
