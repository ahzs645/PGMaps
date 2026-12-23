/* global AbortSignal, URLSearchParams, console, fetch, process, setTimeout */
// Picks where each gallery layer's preview card looks (docs/layer-gallery.md, **The preview card**): asks the layer's
// own service for a card-sized picture at one BC town after another, and keeps the first that shows it clearly.
//   node scripts/layer-gallery/pick-previews.mjs            every layer without a `preview`
//   node scripts/layer-gallery/pick-previews.mjs alr bec    these again
// DataBC's WMS layers only: a prepared raster or a tile layer has its spot written by hand.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { format, resolveConfig } from 'prettier'
import { decodePngPixels } from '../../src/lib/pngPixels.ts'

const FOLDER = 'src/lib/layerGallery/sources'
const [WIDTH, HEIGHT] = [336, 192]
const PLACES = [
  ['Prince George', -122.75, 53.92],
  ['Kamloops', -120.33, 50.68],
  ['Smithers', -127.17, 54.78],
  ['Nelson', -117.29, 49.49],
  ['Williams Lake', -122.14, 52.13],
  ['Vancouver Island', -124.8, 49.25],
  ['Kelowna', -119.49, 49.89],
  ['Fraser Valley', -121.95, 49.17],
  ['Fort St. John', -120.85, 56.25],
  ['Vanderhoof', -124.0, 54.02],
  ['Quesnel', -122.49, 52.98],
  ['Revelstoke', -118.2, 51.0],
  ['Cranbrook', -115.77, 49.51],
  ['Merritt', -120.79, 50.11],
  ['Terrace', -128.6, 54.52],
  ['Mackenzie', -123.09, 55.34],
  ['Clearwater', -120.04, 51.65],
  ['Squamish', -123.15, 49.7],
  ['Dawson Creek', -120.24, 55.76],
  ['Bella Coola', -126.75, 52.37],
  ['Houston', -126.65, 54.4],
  ['Fernie', -115.06, 49.5],
  ['Lillooet', -121.94, 50.69],
  ['Fort Nelson', -122.7, 58.81],
  ['Haida Gwaii', -132.0, 53.4],
]
const R = 6378137
const mercator = (lon, lat) => [(lon * Math.PI * R) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))]

async function picture(access, lon, lat, zoom) {
  const [x, y] = mercator(lon, lat)
  const metres = (2 * Math.PI * R) / (512 * 2 ** zoom)
  const box = [x - (WIDTH / 2) * metres, y - (HEIGHT / 2) * metres, x + (WIDTH / 2) * metres, y + (HEIGHT / 2) * metres]
  const url = `https://openmaps.gov.bc.ca/geo/pub/wms?${new URLSearchParams({
    SERVICE: 'WMS',
    REQUEST: 'GetMap',
    VERSION: '1.1.1',
    LAYERS: `pub:${access.layer}`,
    STYLES: access.styles[0].id,
    FORMAT: 'image/png',
    TRANSPARENT: 'true',
    SRS: 'EPSG:3857',
    WIDTH: String(WIDTH),
    HEIGHT: String(HEIGHT),
    BBOX: box.join(','),
  })}`
  for (let turn = 0; turn < 5; turn++) {
    const answer = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null)
    if (answer?.ok && answer.headers.get('content-type')?.startsWith('image/')) {
      const { width, height, rgba } = decodePngPixels(new Uint8Array(await answer.arrayBuffer()))
      return { data: rgba, info: { width, height } }
    }
    await new Promise((done) => setTimeout(done, 400 * (turn + 1)))
  }
  return null
}

/** How well a picture shows its layer, 0 to 1: enough drawn to see, not one flat sheet. */
function clarity({ data, info }) {
  const cells = new Set()
  let drawn = 0
  let edges = 0
  let last = -1
  for (let i = 0; i < data.length; i += 4) {
    const seen = data[i + 3] > 40
    const colour = seen ? ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4) : -1
    if (seen) {
      drawn++
      const p = i / 4
      cells.add(`${Math.floor((p % info.width) / (info.width / 6))},${Math.floor(p / info.width / (info.height / 4))}`)
    }
    if (colour !== last) edges++
    last = colour
  }
  const share = drawn / (info.width * info.height)
  if (share < 0.002) return 0
  return (
    Math.min(1, cells.size / 12) *
    Math.min(1, edges / (info.height * 4)) *
    (share > 0.97 && edges < info.height * 4 ? 0.5 : 1)
  )
}

const asked = process.argv.slice(2)
const config = await resolveConfig(join(FOLDER, 'alr.json'))
const work = []
for (const name of (await readdir(FOLDER)).filter((file) => file.endsWith('.json'))) {
  const layer = JSON.parse(await readFile(join(FOLDER, name), 'utf8'))
  if (layer.access.kind === 'wms' && (asked.length ? asked.includes(layer.id) : !layer.preview))
    work.push([name, layer])
}
async function run() {
  for (let job = work.shift(); job; job = work.shift()) {
    const [name, layer] = job
    // DataBC's styles skip the scales they were not drawn for, so the layer's own least zoom can still be blank.
    // Whole zooms, which ask for the same pictures the map's 512 px tiles do.
    let best = { score: 0 }
    for (let zoom = Math.max(5, layer.access.minZoom); zoom <= 15 && !best.place; zoom++) {
      let tried = 0
      for (const [place, lon, lat] of PLACES) {
        if (!asked.length && tried++ === 7 && !best.place && zoom < 13) break
        const shot = await picture(layer.access, lon, lat, zoom)
        const score = shot ? clarity(shot) : 0
        if (score > best.score) best = { score, place, at: [lon, lat], zoom }
        if (score > 0.7) break
      }
    }
    console.log(
      layer.id,
      best.place ?? 'NOTHING SEEN',
      `zoom ${best.zoom} (listed ${layer.access.minZoom})`,
      best.score.toFixed(2),
    )
    if (!best.place) continue
    layer.preview = { place: best.place, at: best.at, zoom: best.zoom }
    await writeFile(join(FOLDER, name), await format(JSON.stringify(layer, null, 2), { ...config, parser: 'json' }))
  }
}
await Promise.all([run(), run(), run(), run()])
