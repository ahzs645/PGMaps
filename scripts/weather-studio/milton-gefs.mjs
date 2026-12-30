/* global fetch, process, Buffer, URL, console */
// Regenerate the archived GEFS centres with
// node scripts/weather-studio/milton-gefs.mjs [path/to/aal142024.dat.gz]
// NOAA National Hurricane Center, ATCF public forecast archive.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { format, resolveConfig } from 'prettier'

const source = 'https://ftp.nhc.noaa.gov/atcf/archive/2024/aal142024.dat.gz'
async function download() {
  const response = await fetch(source)
  if (!response.ok) throw Error(source + ' returned HTTP ' + response.status)
  return Buffer.from(await response.arrayBuffer())
}
const bytes = process.argv[2] ? await readFile(process.argv[2]) : await download()
assert.equal(
  createHash('sha256').update(bytes).digest('hex'),
  'd1dcc2407de373d8674ec39307844303db4ed3d7b69e784a65151c7e5c50dfaa',
  'Review the revised NOAA archive before replacing the pinned data.',
)
const members = Array.from({ length: 30 }, (_, i) => 'AP' + String(i + 1).padStart(2, '0'))
const tracks = new Map([...members, 'AC00', 'AEMN'].map((name) => [name, new Map()]))
for (const line of gunzipSync(bytes).toString('utf8').split('\n')) {
  if (!line.startsWith('AL, 14, 2024100812,')) continue
  const [, , , , model, hour, lat, lon, wind, pressure] = line.split(',').map((f) => f.trim())
  const track = tracks.get(model)
  const lead = Number(hour)
  if (!track || lead < 0 || lead > 120 || lead % 6 !== 0) continue
  assert.match(lon, /^\d+W$/)
  assert.match(lat, /^\d+N$/)
  // ATCF coordinates are tenths of a degree. Wind in knots, MSLP in hPa.
  const point = [-Number(lon.slice(0, -1)) / 10, Number(lat.slice(0, -1)) / 10, Number(wind), Number(pressure)]
  assert.ok(point.every(Number.isFinite) && point[0] < 0 && point[1] > 0 && point[2] > 0 && point[3] > 0)
  // The same forecast can occur on multiple wind threshold rows.
  if (track.has(lead)) assert.deepEqual(track.get(lead), point)
  track.set(lead, point)
}
const output = {}
for (const [model, track] of tracks) {
  assert.equal(track.size, 21, 'Incomplete 6 h track for ' + model)
  output[model] = Array.from({ length: 21 }, (_, i) => track.get(i * 6))
}
const destination = new URL('../../src/pages/dev-weather-studio/hazards/milton-gefs.json', import.meta.url)
await writeFile(
  destination,
  await format(JSON.stringify(output), { ...(await resolveConfig(destination)), parser: 'json' }),
)
console.log('Saved 30 perturbed members, the AC00 control and the published AEMN mean at 21 forecast steps.')
