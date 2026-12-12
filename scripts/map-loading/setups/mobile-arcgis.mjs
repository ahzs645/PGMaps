// Native reader proxy for the two service paths in the published Prague chapter.
// Fetch the same source and geometry in both runs. The baseline paints a fixed feature colour.
export async function setup({ page }) {
  await page.evaluate(async (baseline) => {
    const { withBase } = await import('/src/lib/dataUrl.ts')
    const { geographicPoint } = await import('/src/maps/project-story/editorial/adapters/arcgisWebMap.ts')
    const { webMapLayers } = await import('/apps/mobile/src/projects/arcgis.ts')
    const r = { signal: new AbortController().signal, json: async (path) => (await fetch(withBase(path))).json() }
    const d = await r.json('/data/story-documents/prague/story.json')
    const resource = (id) => d.resources[d.nodes[id].data.map].data
    const focus = resource('n-XtlCNI')
    const [lng, lat] = geographicPoint(focus.center)
    const map = window.__m
    map.jumpTo({ center: [lng, lat], zoom: 15 })
    const load = (ref) =>
      webMapLayers(
        r,
        { layer: { data: ref.webmapUrl, webMap: ref.mapLayers ?? [] } },
        { camera: { lng, lat, z: 15 }, bounds: [lng - 0.006, lat - 0.004, lng + 0.006, lat + 0.004] },
      )
    const [overlay] = await load(focus)
    const [image] = await load(resource('n-Dj1K2X'))
    const { opacity, ...tiles } = image.raster
    map.addSource('arcgis-imagery', { type: 'raster', ...tiles })
    map.addLayer({ id: 'prague-tiles', source: 'arcgis-imagery', type: 'raster', paint: { 'raster-opacity': opacity } })
    map.addSource('arcgis-buildings', { type: 'geojson', data: overlay.source })
    map.addLayer({
      id: 'prague-buildings',
      source: 'arcgis-buildings',
      type: 'fill',
      paint: {
        'fill-color': baseline ? '#dc7833' : overlay.style.fillColor,
        'fill-opacity': overlay.style.fillOpacity,
      },
    })
  }, process.env.PGMAPS_ARCGIS_BASELINE === '1')
}
