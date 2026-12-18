// Use the exact local source and paint Field gives MapLibre Native, with no online basemap.
import process from 'node:process'

export async function setup({ page }) {
  await page.evaluate(async (id) => {
    const { trailMap, winterLayers, winterPaper, trailCamera } = await import('/apps/mobile/src/ski/style.ts')
    const { shapes, data } = trailMap(id)
    const map = window.__m
    const canvas = map.getCanvas()
    const camera = trailCamera(data.boundary, {
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      insets: { top: 90, bottom: 120, left: 24, right: 24 },
    })
    await new Promise((resolve) => {
      map.once('style.load', resolve)
      map.setStyle(
        {
          ...winterPaper,
          sources: { 'ski-trails': { type: 'geojson', data: shapes } },
          layers: [...winterPaper.layers, ...winterLayers()],
        },
        { diff: false },
      )
    })
    map.jumpTo(camera)
  }, process.env.SKI_HILL)
}
