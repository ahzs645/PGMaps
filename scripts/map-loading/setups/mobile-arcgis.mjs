/* global window, fetch, AbortController, process, console */
// Native reader proxy for the two service paths in the published Prague chapter.
// Keep the same sources mounted as Field's gesture window follows the camera.
export async function setup({ page }) {
  await page.evaluate(async (baseline) => {
    const { withBase } = await import('/src/lib/dataUrl.ts')
    const { geographicPoint } = await import('/src/maps/project-story/editorial/adapters/arcgisWebMap.ts')
    const { webMapLayers, followBuildings, fitsBuildingQuery, ArcgisCache } =
      await import('/apps/mobile/src/projects/arcgis.ts')
    const cache = new ArcgisCache()
    const reader = (signal) => ({ signal, json: async (path) => (await fetch(withBase(path), { signal })).json() })
    const r = reader(new AbortController().signal)
    const d = await r.json('/data/story-documents/prague/story.json')
    const resource = (id) => d.resources[d.nodes[id].data.map].data
    const focus = resource('n-XtlCNI')
    const [lng, lat] = geographicPoint(focus.center)
    const map = window.__m
    map.jumpTo({ center: [lng, lat], zoom: 15 })
    const load = (ref, view, source = r) =>
      webMapLayers(
        source,
        { layer: { data: ref.webmapUrl, webMap: ref.mapLayers ?? [] } },
        view ?? { camera: { lng, lat, z: 15 }, bounds: [lng - 0.006, lat - 0.004, lng + 0.006, lat + 0.004] },
        cache,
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
    if (baseline) return
    let pending
    const follow = followBuildings((view) => {
      pending?.abort()
      if (!fitsBuildingQuery(view.bounds)) return
      const controller = new AbortController()
      pending = controller
      void load(focus, view, reader(controller.signal))
        .then(([layer]) => {
          if (!controller.signal.aborted) map.getSource('arcgis-buildings').setData(layer.source)
        })
        .catch((error) => {
          if (!controller.signal.aborted) console.error(error)
        })
    })
    const update = (moving) => {
      const { lng, lat } = map.getCenter()
      const bounds = map.getBounds().toArray().flat()
      follow.update({ camera: { lng, lat, z: map.getZoom() }, bounds }, moving)
    }
    map.on('move', () => update(true))
    map.on('moveend', () => update(false))
    map.once('remove', () => {
      pending?.abort()
      follow.dispose()
    })
  }, process.env.PGMAPS_ARCGIS_BASELINE === '1')
}
