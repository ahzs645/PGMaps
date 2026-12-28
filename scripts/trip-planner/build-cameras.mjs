/**
 * The highway cameras the trip planner offers: where each stands, what it looks at. The pictures
 * themselves are read live from DriveBC by the camera's number; only this list is kept, because
 * DriveBC's list does not allow a browser to read it from another site.
 *
 *   node scripts/trip-planner/build-cameras.mjs [saved-list.json]
 */
import { readFile, writeFile } from 'node:fs/promises'

const OUT = 'public/data/trip-planner/cameras.json'
const URL_LIST = 'https://www.drivebc.ca/api/webcams/'

const saved = process.argv[2]
const raw = saved
  ? JSON.parse(await readFile(saved, 'utf8'))
  : await fetch(URL_LIST).then((response) => {
      if (!response.ok) throw new Error(`DriveBC answered ${response.status}`)
      return response.json()
    })
const cameras = raw
  .filter((camera) => camera.is_on && camera.should_appear && camera.location?.type === 'Point')
  .map((camera) => ({
    id: camera.id,
    name: camera.name,
    caption: camera.caption,
    highway: camera.highway_display || camera.highway || '',
    // Who else to credit, or why the picture is sometimes late: DriveBC's own words.
    ...(camera.credit ? { note: camera.credit.replace(/<[^>]*>/g, '').trim() } : {}),
    at: camera.location.coordinates.slice(0, 2).map((value) => Math.round(value * 1e5) / 1e5),
  }))
  .sort((a, b) => a.id - b.id)
if (cameras.length < 500) throw new Error(`Only ${cameras.length} cameras: the list has changed shape`)
await writeFile(OUT, `[\n${cameras.map((camera) => JSON.stringify(camera)).join(',\n')}\n]\n`)

const sourcesPath = 'public/data/trip-planner/sources.json'
const sources = JSON.parse(await readFile(sourcesPath, 'utf8').catch(() => '{}'))
sources.cameras = {
  source: 'BC HighwayCams (DriveBC, BC Ministry of Transportation and Transit)',
  url: 'https://catalogue.data.gov.bc.ca/dataset/bc-highway-cams',
  license: 'Open Government Licence - British Columbia',
  note: `${cameras.length} cameras in service when the list was read. Pictures are read live from DriveBC.`,
}
await writeFile(sourcesPath, JSON.stringify(sources, null, 2) + '\n')
console.log(`${cameras.length} cameras`)
