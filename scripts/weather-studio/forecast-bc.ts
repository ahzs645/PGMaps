/**
 * Pack the paired BC forecast capture. Run with the original response retained in
 * the archive, never a new live request to the rolling forecast URL.
 *
 * npx tsx scripts/weather-studio/forecast-bc.ts /path/to/gem-bc.json
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { parseLive } from '../../src/pages/dev-weather-studio/forecast/live'
import { forecastRequest, VISIBLE_HISTORY } from '../../src/pages/dev-weather-studio/forecast/request'
import { BC_REPLAY_BOUNDS, BC_REPLAY_TIME } from '../../src/pages/dev-weather-studio/forecast/types'

const raw = readFileSync(process.argv[2], 'utf8').trim()
const request = forecastRequest('gem_seamless', BC_REPLAY_BOUNDS)
const run = parseLive(JSON.parse(raw), request)
if (run.times.length !== 72 || run.times[VISIBLE_HISTORY] !== BC_REPLAY_TIME) {
  throw new Error('This GEM forecast does not match the December 2026 CAMS replay.')
}

const details = {
  model: request.model,
  capturedAt: '2026-12-29T19:46:39Z',
  url: request.url,
  grid: request.grid,
  attribution:
    'GEM seamless from Environment and Climate Change Canada via Open-Meteo. PGMaps sampled a 9 × 7 grid. Original provider response in data.',
  terms: 'https://open-meteo.com/en/terms',
  license: 'https://creativecommons.org/licenses/by/4.0/',
  upstream:
    'Contains information licensed under the Open Government Licence – Canada. https://open.canada.ca/en/open-government-licence-canada',
}
const json = JSON.stringify(details).slice(0, -1) + ',"data":' + raw + '}'
const out = new URL(
  '../../vendor/bcdatamapper/datascrapers/weather-replays/output/gem-bc-20261229.json.gz',
  import.meta.url,
)
writeFileSync(out, gzipSync(json, { level: 9 }))
