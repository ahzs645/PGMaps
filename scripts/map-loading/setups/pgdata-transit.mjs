// Open /pgdata?tab=transit with --map ':has(> .maplibregl-map)' --journey none
// --host /data/transit/ --host bc_transit_pg_stops --host transit_bus_stops.
// The shared map lives in a detached DOM node. Its parent has the React context for findMap.
export async function setup({ page }) {
  await page.waitForFunction(() => {
    const map = window.__m
    // Baseline builds drew the route and its casing as two MapLibre lines.
    return (
      document.querySelector('canvas[data-transit-network]') ||
      map.getLayersOrder().some((id) => id.startsWith('line-layer-'))
    )
  })
  return page.evaluate(() => {
    const map = window.__m
    map.jumpTo({ center: [-122.74965, 53.91288], zoom: 11.75 })
    const canvas = 'canvas[data-transit-network]'
    return document.querySelector(canvas)
      ? { canvas }
      : { layers: map.getLayersOrder().filter((id) => id.startsWith('line-layer-')) }
  })
}

export const actions = [
  ['to-street', -122.74965, 53.91288, 15.3],
  ['across-patricia', -122.75495, 53.91049, 15.3],
  ['to-city', -122.74965, 53.91288, 11.75],
].map(([name, lon, lat, zoom]) => ({
  name,
  holdMs: 500,
  run: ({ page }) =>
    page.evaluate(
      ({ lon, lat, zoom }) =>
        new Promise((resolve) => {
          window.__m.once('moveend', () => resolve())
          window.__m.easeTo({ center: [lon, lat], zoom, duration: 2500, essential: true })
        }),
      { lon, lat, zoom },
    ),
}))
