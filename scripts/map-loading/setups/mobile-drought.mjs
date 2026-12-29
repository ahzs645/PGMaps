// Use the native report keys, GeoJSON and paint at a stable camera.
// /explorer --layer map-areas --host /drought/ --center -124,54 --zoom 5.4 --width 390 --height 844
export async function setup({ page }) {
  await page.evaluate(async () => {
    const { withBase } = await import('/src/lib/dataUrl.ts')
    const { featuresFor } = await import('/src/lib/mapApps/places.ts')
    const { mapColours } = await import('/src/lib/mapApps/colours.ts')
    const { droughtPaint } = await import('/src/maps/drought/constants.ts')
    const [{ features }, { records }] = await Promise.all(
      ['basins.geojson', 'timeseries.json'].map((file) =>
        fetch(withBase('/data/drought/' + file)).then((response) => response.json()),
      ),
    )
    const places = features.map(({ properties: p, geometry }) => ({
      title: p.basinName,
      layer: 'Basins',
      geometry,
      detail: [],
      facts: { drought: records.filter((r) => r.basinId === p.basinId).map((r) => [r.startDate, r.droughtLevel]) },
    }))
    const dates = [...new Set(records.map((r) => r.startDate))].sort().slice(-8)
    const map = window.__m
    map.jumpTo({ center: [-124, 54], zoom: 5.4 })
    map.addSource('map-results', { type: 'geojson', data: featuresFor(places) })
    window.changeReport = (index) => {
      const paint = mapColours('drought', places, { kind: 'drought', date: dates[index] }).paint
      if (map.getLayer('map-areas')) map.setPaintProperty('map-areas', 'fill-color', paint)
      else
        map.addLayer({
          id: 'map-areas',
          type: 'fill',
          source: 'map-results',
          paint: { 'fill-color': paint, 'fill-opacity': droughtPaint?.fillOpacity ?? 0.58 },
        })
    }
    window.changeReport(7)
  })
}
export const actions = [
  {
    name: 'report-change',
    holdMs: 1300,
    async run({ page }) {
      await page.evaluate(() =>
        [1, 3, 4, 6, 7].forEach((index, i) => setTimeout(() => window.changeReport(index), i * 110)),
      )
    },
  },
]
