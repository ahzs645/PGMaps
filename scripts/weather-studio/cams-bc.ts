/**
 * Package the paired BC air forecast without querying the rolling API.
 * npx tsx scripts/weather-studio/cams-bc.ts /path/to/bc-grid.json
 * To repack, pass no arguments and the embedded provider response is reused.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { camsRequest, parseCams } from '../../src/pages/dev-weather-studio/air/cams'
import {
  CAMS_ATTRIBUTION,
  CAMS_LICENSE,
  CAMS_DOI,
  CAMS_PROCESSING,
  camsNotice,
  camsCitation,
} from '../../src/pages/dev-weather-studio/air/camsAttribution'
import { BC_REPLAY_BOUNDS, BC_REPLAY_TIME } from '../../src/pages/dev-weather-studio/forecast/types'
import { VISIBLE_HISTORY } from '../../src/pages/dev-weather-studio/forecast/request'

const out = new URL(
  '../../vendor/bcdatamapper/datascrapers/weather-replays/output/cams-bc-20261229.json.gz',
  import.meta.url,
)
const raw = process.argv[2]
  ? readFileSync(process.argv[2], 'utf8').trim()
  : gunzipSync(readFileSync(out)).toString('utf8').split(',"data":').pop()!.slice(0, -1)
const request = camsRequest(BC_REPLAY_BOUNDS)
const data = JSON.parse(raw)
const run = parseCams(data, request.grid)
const query = new URL(request.url).searchParams
const latitude = query.get('latitude')!.split(',').map(Number)
const longitude = query.get('longitude')!.split(',').map(Number)
// CAMS reports the nearest native cell on its 0.4 degree grid.
for (const [i, point] of data.entries()) {
  if (!(Math.abs(point.latitude - latitude[i]) <= 0.201 && Math.abs(point.longitude - longitude[i]) <= 0.201))
    throw new Error('The input does not match the CAMS grid over British Columbia.')
}
if (
  run.times.length !== 72 ||
  run.times[VISIBLE_HISTORY] !== BC_REPLAY_TIME ||
  !run.frames.every((frame) => frame.drawable)
) {
  throw new Error('The CAMS response does not match the December 2026 GEM replay.')
}

const metadata = {
  model: 'cams_global',
  capturedAt: '2026-12-29T19:42:13Z',
  url: request.url,
  grid: request.grid,
  attribution: CAMS_ATTRIBUTION + '. ' + CAMS_PROCESSING + ' Original provider response in data.',
  terms: 'https://open-meteo.com/en/terms',
  license: CAMS_LICENSE,
  upstream: camsNotice(BC_REPLAY_TIME),
  citation: camsCitation(BC_REPLAY_TIME),
  dataset: CAMS_DOI,
}
const json = JSON.stringify(metadata).slice(0, -1) + ',"data":' + raw + '}'
writeFileSync(out, gzipSync(json, { level: 9 }))
