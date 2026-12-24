/* global AbortSignal, URLSearchParams, fetch, setTimeout */
// One GetMap picture from DataBC, decoded, for the layer gallery's own checks.
import { decodePngPixels } from '../../src/lib/pngPixels.ts'

const WIDTH = 336
const HEIGHT = 192
const R = 6378137
const mercator = (lon, lat) => [(lon * Math.PI * R) / 180, R * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))]

/** What DataBC draws round a place at a whole zoom, in the scale of the map's 512 px tiles. Null when it never answers. */
export async function picture(access, lon, lat, zoom, style = access.styles[0].id) {
  const [x, y] = mercator(lon, lat)
  const metres = (2 * Math.PI * R) / (512 * 2 ** zoom)
  const box = [x - (WIDTH / 2) * metres, y - (HEIGHT / 2) * metres, x + (WIDTH / 2) * metres, y + (HEIGHT / 2) * metres]
  const url = `https://openmaps.gov.bc.ca/geo/pub/wms?${new URLSearchParams({
    SERVICE: 'WMS',
    REQUEST: 'GetMap',
    VERSION: '1.1.1',
    LAYERS: `pub:${access.layer}`,
    STYLES: style,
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
