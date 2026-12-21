// Native reference overlay contract exercised in the web renderer at phone dimensions.
// Run /explorer with --layer map-reference --host /census/ --width 390 --height 844.
export async function setup({ page }) {
  await page.evaluate(async () => {
    const { regions } = await import('/src/lib/mapApps/boundaries.ts')
    const { referencePlaces, referenceShapes } = await import('/src/lib/mapApps/referenceAreas.ts')
    const { withBase } = await import('/src/lib/dataUrl.ts')
    const map = window.__m
    map.jumpTo({ center: [-122.75, 53.914], zoom: 11.6 })
    const read = async (level) => {
      const response = await fetch(withBase(regions[level].file))
      if (!response.ok) throw Error('Missing boundary data')
      const { features } = await response.json()
      return referenceShapes(referencePlaces(features, level)).data
    }
    const { above, referenceLine, referenceHalo } = await import('/apps/mobile/src/maps/layerOrder.ts')
    map.addSource('map-order', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    for (const id of Object.values(above)) map.addLayer({ id, type: 'circle', source: 'map-order' })
    // Simulate points already on screen before both the boundaries and project area arrive.
    map.addSource('chapter-places', {
      type: 'geojson',
      data: { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-122.75, 53.914] } },
    })
    for (const [id, ceiling] of [
      ['chapter-place-dots', above.pins],
      ['map-point', above.points],
    ]) {
      map.addLayer({ id, type: 'circle', source: 'chapter-places' }, ceiling)
    }
    const source = 'map-reference-areas'
    map.addSource(source, { type: 'geojson', data: await read('da') })
    map.addLayer({ id: 'map-reference-halo', type: 'line', source, paint: referenceHalo }, above.reference)
    map.addLayer({ id: 'map-reference', type: 'line', source, paint: referenceLine }, above.reference)
    map.addLayer({ id: 'story-area', type: 'fill', source }, above.shapes)
    const order = map.getStyle().layers.map((l) => l.id)
    const ids = ['story-area', 'map-reference-halo', 'map-reference', 'map-point', 'chapter-place-dots']
    if (ids.some((id, i) => !order.includes(id) || (i && order.indexOf(id) <= order.indexOf(ids[i - 1])))) {
      throw Error('A late layer can cover points')
    }
    window.changeArea = async (level) => map.getSource('map-reference-areas').setData(await read(level))
  })
}
export const actions = [
  {
    name: 'area-change',
    holdMs: 1200,
    async run({ page }) {
      await page.evaluate(() => window.changeArea('ct'))
    },
  },
]
