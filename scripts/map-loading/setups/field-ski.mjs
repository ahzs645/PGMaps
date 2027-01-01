// Exercise Field's shared camera, local elevation archive and trail paint with GL JS.
// Start Metro once to generate the assets. Set SKI_3D=1 for the raised camera and trees, SKI_DARK=1 for the dark map.
import process from 'node:process'
import fs from 'node:fs'
import { decode, encode } from 'fast-png'
import { PMTiles } from 'pmtiles'

/** MapLibre Native draws a parent tile where the archive has no finer one. GL JS leaves a hole, so cut the parent up. */
async function elevationTile(archive, z, x, y) {
  for (let up = 0; z - up >= 8; up++) {
    const tile = await archive.getZxy(z - up, x >> up, y >> up)
    if (!tile) continue
    if (!up) return Buffer.from(tile.data)
    const { data } = decode(new Uint8Array(tile.data))
    const size = 256 >> up
    const [left, top] = [(x & (2 ** up - 1)) * size, (y & (2 ** up - 1)) * size]
    const out = new Uint8Array(256 * 256 * 3)
    for (let i = 0; i < 256 * 256; i++) {
      const from = ((top + ((i >> 8) >> up)) * 256 + left + ((i & 255) >> up)) * 3
      out.set(data.subarray(from, from + 3), i * 3)
    }
    return Buffer.from(encode({ data: out, width: 256, height: 256, channels: 3, depth: 8 }))
  }
}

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
    const body = await elevationTile(archive, z, x, y)
    if (body) await route.fulfill({ body, contentType: 'image/png' })
    else await route.fulfill({ status: 204 })
  })
  await page.evaluate(
    async ({ id, raised, satellite, dark, minzoom, maxzoom, bounds }) => {
      const { trailMap, winterLayers, winterPaper, trailCamera, skiDem, skiRelief } =
        await import('/apps/mobile/src/ski/style.ts')
      const { AROUND, AROUND_URL, aroundLayers } = await import('/apps/mobile/src/ski/around.ts')
      const { IMAGE_RATIO, MAP_SIGNS } = await import('/src/pages/dev-ski-hills/mapSigns.ts')
      const { hillView } = await import('/src/pages/dev-ski-hills/skiHill.ts')
      const { WINTER, WINTER_NIGHT } = await import('/src/pages/dev-ski-hills/winterStyle.ts')
      const palette = dark ? WINTER_NIGHT : WINTER
      const paper = winterPaper(palette)
      const { shapes, data, destination } = trailMap(id)
      const demId = skiDem.id
      const around = aroundLayers(!satellite, palette)
      const [woods, ...trails] = winterLayers(data, undefined, true, palette, destination.boundarySign)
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
            ...paper,
            sources: {
              [demId]: dem,
              ...(raised ? { ground: dem } : {}),
              [AROUND]: { type: 'vector', url: AROUND_URL },
              'ski-trails': { type: 'geojson', data: shapes },
            },
            layers: [
              ...paper.layers,
              ...around.ground,
              woods,
              skiRelief(destination.shading, true, palette),
              ...around.over,
              ...around.names,
              ...trails,
            ],
          },
          { diff: false },
        )
      })
      for (const [id, draw] of Object.entries(MAP_SIGNS)) {
        const canvas = draw()
        const image = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        if (!map.hasImage(id)) map.addImage(id, image, { pixelRatio: IMAGE_RATIO })
      }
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
      dark: process.env.SKI_DARK === '1',
      satellite: process.env.SKI_SATELLITE === '1',
      raised: process.env.SKI_3D === '1',
      minzoom: minZoom,
      maxzoom: maxZoom,
      bounds: [minLon, minLat, maxLon, maxLat],
    },
  )
}
