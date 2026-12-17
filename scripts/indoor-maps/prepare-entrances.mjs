// Read only the public visitor projection. This cannot verify exterior doors.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const repo = fileURLToPath(new URL('../../', import.meta.url))
const source = resolve(repo, process.env.OPENINDOORMAPS_DIR || '../openindoormaps', 'app')
const host = resolve(repo, 'src/pages/dev-indoor-maps')
const { projectOpenIndoorPoint } = await import(
  pathToFileURL(resolve(source, 'indoor-project/vendor/geo-toolkit/indoor/index.js'))
)
const packet = async (file) => JSON.parse(await readFile(resolve(source, 'campus-map', file), 'utf8'))
const scene = await packet('scene/scene.json')
const manifest = await packet('manifest.json')
const places = await packet('scene/places.json')
const bytes = await readFile(resolve(source, 'campus-map/network.json'))
const db = JSON.parse(bytes)
const trails = JSON.parse(await readFile(resolve(host, 'trails.json'), 'utf8'))
if (
  createHash('sha256').update(bytes).digest('hex') !== manifest.network ||
  db.graph !== manifest.graph ||
  scene.graph !== manifest.graph
)
  throw Error('Check public graph and drawing revisions.')
// Explicit hypotheses only. L11 ends at the fitted footprint cut, not at a graph vertex.
const proposed = [
  ['06-201', '2', 'L11', 'e0236', 'Conference Centre', 'Check the bus loop approach and how it reaches Floor 2.'],
  [
    '07-211',
    '1',
    'L18',
    'n0313',
    'Agora Courtyard',
    'Locate the exterior door. The indoor graph ends at an area stop.',
  ],
  [
    '04-238',
    '2',
    'L16',
    'n0304',
    'Research Laboratory',
    'Check the entrance separately from the missing 35.7 m stretch on the trail.',
  ],
  [
    '10-1314',
    '1',
    'L04',
    'n0079',
    'Teaching and Learning Centre',
    'Check the north approach and the change of level on Floor 1.',
  ],
]
const candidates = proposed.map(([room, floor, trail, target, building, review]) => {
  const matches = places.filter((p) => p.number === room && p.floor === floor)
  const stop = db.places.find((p) => p.key === matches[0]?.key)
  if (
    matches.length !== 1 ||
    stop?.status !== 'Direct' ||
    stop.d.length !== 1 ||
    stop.n !== room ||
    !trails.edges.some((e) => e.sourceRoute === trail && [e.id, e.from, e.to].includes(target))
  )
    throw Error('Review endpoints for ' + room)
  const index = stop.d[0]
  const [px, py, level] = db.v[index]
  const [x, height, z] = projectOpenIndoorPoint([px, -py, db.levels[level][1]], scene.transform, 0, 0)
  const doors = new Set(
    db.e.filter((e) => e.a === index || e.b === index).flatMap((e) => (e.door == null ? [] : [e.door])),
  )
  if (doors.size > 1) throw Error('Review which door to use at ' + room)
  return {
    room,
    floor,
    trail,
    target,
    building,
    review,
    level,
    height,
    x,
    z,
    role: stop.role,
    indoorDoor: [...doors][0] ?? null,
  }
})
const output = resolve(host, 'entrances.json')
const data =
  JSON.stringify({ graph: db.graph, outline: scene.outline, trails: trails.sourceSha256, candidates }, null, 2) + '\n'
if (process.argv.includes('--write')) await writeFile(output, data)
else if ((await readFile(output, 'utf8')) !== data)
  throw Error('Stale entrance review. Check the changed drawing, network and paths before rebuilding.')
console.log('Checked ' + candidates.length + ' hallway stops and trail targets. Exterior access remains unverified.')
