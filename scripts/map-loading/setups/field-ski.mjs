// Exercise Field's shared camera, local elevation archive and trail paint with GL JS.
// Start Metro once to generate the assets. Set SKI_3D=1 for the raised camera and trees.
import process from 'node:process'
import fs from 'node:fs'
import { PMTiles } from 'pmtiles'

export async function setup({ page }) {
  const id = process.env.SKI_HILL ?? 'hart'
  const dir = 'apps/mobile/.expo/indoor/'
  const index = fs.readFileSync(dir + 'ski-assets.js', 'utf8')
  const name = index.match(new RegExp(id + '-[a-f0-9-]+\\.pmtiles'))?.[0]
  if (!name) throw Error('First generate the Field assets with Metro')
  const bytes = fs.readFileSync(dir + name)
  const archive = new PMTiles({
    getKey: () => name,
    getBytes: async (offset, length) => ({
      data: bytes.buffer.slice(bytes.byteOffset + offset, bytes.byteOffset + offset + length),
    }),
  })
  const { minZoom, maxZoom, minLon, minLat, maxLon, maxLat } = await archive.getHeader()
  await page.route('**/field-test-dem/**', async (route) => {
    const [z, x, y] = new URL(route.request().url()).pathname.split('/').slice(-3).map(Number)
    const tile = await archive.getZxy(z, x, y)
    if (tile) await route.fulfill({ body: Buffer.from(tile.data), contentType: 'image/png' })
    else await route.fulfill({ status: 204 })
  })
  await page.evaluate(
    async ({ id, raised, satellite, minzoom, maxzoom, bounds }) => {
      const { trailMap, winterLayers, winterPaper, trailCamera, skiDem, skiRelief } =
        await import('/apps/mobile/src/ski/style.ts')
      const { hillView } = await import('/src/pages/dev-ski-hills/skiHill.ts')
      const { shapes, data, destination } = trailMap(id)
      const demId = skiDem.id
      const dem = {
        type: 'raster-dem',
        tiles: [location.origin + '/field-test-dem/{z}/{x}/{y}'],
        encoding: 'terrarium',
        tileSize: 256,
        minzoom,
        maxzoom,
        bounds,
      }
      const map = window.__m
      const canvas = map.getCanvas()
      const camera = trailCamera(
        data.boundary,
        {
          width: canvas.clientWidth,
          height: canvas.clientHeight,
          insets: { top: 90, bottom: 120, left: 24, right: 24 },
        },
        raised ? { ...hillView(data), exaggeration: destination.exaggeration } : undefined,
      )
      await new Promise((resolve) => {
        map.once('style.load', resolve)
        map.setStyle(
          {
            ...winterPaper,
            sources: {
              [demId]: dem,
              ...(raised ? { ground: dem } : {}),
              'ski-trails': { type: 'geojson', data: shapes },
            },
            layers: [...winterPaper.layers, skiRelief(destination.shading), ...winterLayers()],
          },
          { diff: false },
        )
      })
      if (satellite) {
        const { SATELLITE_SOURCE } = await import('/src/lib/geo/satellite.ts')
        map.addSource('ski-imagery', { type: 'raster', ...SATELLITE_SOURCE })
        map.addLayer({ id: 'ski-satellite', type: 'raster', source: 'ski-imagery' }, 'ski-area')
      }
      if (raised) {
        const { treeLayer } = await import('/src/pages/dev-ski-hills/treeLayer.ts')
        const { readForest } = await import('/src/pages/dev-ski-hills/forest.ts')
        const file = await fetch('/src/pages/dev-ski-hills/data/' + id + '-trees.bin')
        map.setTerrain({ source: 'ground', exaggeration: destination.exaggeration })
        if (!satellite)
          map.addLayer(treeLayer('field-standing-trees', readForest(await file.arrayBuffer())), 'ski-boundary')
      }
      map.jumpTo(camera)
    },
    {
      id,
      satellite: process.env.SKI_SATELLITE === '1',
      raised: process.env.SKI_3D === '1',
      minzoom: minZoom,
      maxzoom: maxZoom,
      bounds: [minLon, minLat, maxLon, maxLat],
    },
  )
}
