// Read only the public visitor projection. This cannot verify exterior doors.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { projectOpenIndoorPoint } from '@pgmaps/geo-toolkit/indoor'
const repo = fileURLToPath(new URL('../../', import.meta.url))
const source = resolve(repo, process.env.OPENINDOORMAPS_DIR || '../openindoormaps', 'app')
const host = resolve(repo, 'src/pages/dev-indoor-maps')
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
// The original four controls also set the shell's vertical datum. Keep subsequent
// walk-up estimates separate. Via points are local drawing metres, door to trail.
// Only public visitor stops can become destinations. Verify all access on site.
const walks = JSON.parse(await readFile(resolve(host, 'campus-paths.json'), 'utf8'))
if (walks.sourceSha256 !== trails.sourceSha256) throw Error('Recheck the outdoor path revision.')
const hall = 'Charles J. McCaffray Hall'
const library = 'Geoffrey R. Weller Library'
const agora = 'Agora Courtyard'
const lab = 'Teaching Laboratory'
const medical = 'Northern Medical'
const additional = [
  ['03-1052', '2', 'W24', 'n3403', hall, 'Check the recessed west door under the canopy.', [[39.2, 125.3]]],
  ['03-1101', '2', 'L03', 'n0037', hall, 'Confirm the south entrance from the bus loop sidewalk.', [[64, 174.6]]],
  [
    '04-201',
    '2',
    'W26',
    'n3605',
    'Research Laboratory',
    'Check the north stairs and the walk along the link to Building 8.',
    [[-38.5, -59]],
  ],
  ['05-165', '1', 'W17', 'n2702', library, 'Confirm the southeast vestibule facing the plaza.', [[70.2, 21.3]]],
  ['05-180', '1', 'W21', 'n3102', library, 'Check the east entrance beside Ring Road.', [[95.4, -20.7]]],
  ['05-185', '1', 'W20', 'n3001', library, 'Check the recessed north entrance and its opening hours.', [[83, -30.2]]],
  [
    '06-215',
    '2',
    'L01',
    'n0002',
    'Conference Centre',
    'Check the south vestibule and the path to the bus loop.',
    [[-10.2, 135]],
  ],
  [
    '06-260',
    '2',
    'W25',
    'n3504',
    'Northern University Student Centre',
    'Confirm public access through the pub entrance and check opening hours.',
    [
      [-55.9, 120.3],
      [-57.5, 120.8],
    ],
  ],
  ['07-100', '1', 'W22', 'n3204', agora, 'Check the north stairs between the Library and the theatre.', [[37, -38.2]]],
  ['07-201', '1', 'W18', 'n2802', agora, 'Check the set of doors facing the east plaza.', [[47.9, 33.2]]],
  [
    '07-302',
    '1',
    'W19',
    'n2906',
    agora,
    'Check the cafeteria vestibule and the steps at the edge of the plaza.',
    [[46.4, 82.6]],
  ],
  [
    '08-156',
    '1',
    'W28',
    'n3801',
    lab,
    'Check the east vestibule at the turnaround. Stay clear of the service drive.',
    [[-9.2, -135.5]],
  ],
  ['08-217', '2', 'W26', 'n3600', lab, 'Check the west door beside the raised link to Building 4.', [[-11.2, -77]]],
  [
    '08-267',
    '2',
    'W27',
    'n3705',
    lab,
    'Confirm the upper west walk over the lecture rooms and check door access.',
    [
      [-15.2, -129.9],
      [-16.5, -129.6],
    ],
  ],
  [
    '09-201',
    '1',
    'W11',
    'n2106',
    medical,
    'Check the double doors at the east end of the theatre corridor.',
    [[38.5, -61.1]],
  ],
  ['09-260', '1', 'W12', 'n2205', medical, 'Check the east lobby and steps under the upper storey.', [[75.6, -86.7]]],
  [
    '09-270',
    '1',
    'W16',
    'n2605',
    medical,
    'Check the south vestibule and the crossing by the service drive.',
    [[75.9, -76.5]],
  ],
  [
    '10-1300',
    '1',
    'W29',
    'n3903',
    'Teaching and Learning Centre',
    'Check the south vestibule at the turnaround. Stay clear of the service drive.',
    [[12.7, -150.8]],
  ],
]

function candidate([room, floor, trail, target, building, review, via]) {
  const matches = places.filter((p) => p.number === room && p.floor === floor)
  const stop = db.places.find((p) => p.key === matches[0]?.key)
  if (
    matches.length !== 1 ||
    stop?.status !== 'Direct' ||
    stop.d.length !== 1 ||
    stop.n !== room ||
    !(
      trails.edges.some((e) => e.sourceRoute === trail && [e.id, e.from, e.to].includes(target)) ||
      walks.additions.some((p) => p.id === trail && p.nodes.includes(target))
    )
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
    via,
  }
}

// A lower bound only. Relax all public segments in both directions, even closed
// and measured links. The visitor still checks access, closures and actual cost.
// Round down and use zero for unknown or unreachable stops.
const fixed = proposed.map(candidate)
const extra = additional.map(candidate)
const stops = [...fixed, ...extra]
const adjacency = db.v.map(() => [])
for (const { a, b, m } of [...db.e, ...db.checkedEdges]) {
  if (!Number.isFinite(m) || m < 0) throw Error('Invalid edge')
  adjacency[a].push([b, m])
  adjacency[b].push([a, m])
}
const distances = Object.fromEntries(
  db.places.filter((p) => p.d.length && p.status === 'Direct').map((p) => [p.key, []]),
)
for (const { room, floor } of stops) {
  const { key } = places.find((p) => p.number === room && p.floor === floor)
  const [start] = db.places.find((p) => p.key === key).d
  const metres = db.v.map(() => Infinity)
  metres[start] = 0
  const work = [start]
  for (const i of work) {
    for (const [j, m] of adjacency[i]) {
      const next = metres[i] + m
      if (next < metres[j]) {
        metres[j] = next
        work.push(j)
      }
    }
  }
  for (const { d, key } of db.places) {
    if (!distances[key]) continue
    const best = Math.min(...d.map((i) => metres[i]))
    distances[key].push(Number.isFinite(best) ? Math.floor(best) : 0)
  }
}

for (const [name, candidates] of [
  ['entrances', fixed],
  ['approaches', extra],
]) {
  const output = resolve(host, name + '.json')
  const packet = { graph: db.graph, outline: scene.outline, trails: trails.sourceSha256, candidates }
  const data =
    (name === 'entrances'
      ? JSON.stringify(packet, null, 2)
      : JSON.stringify({ ...packet, rooms: stops.map((s) => s.room), distances })) + '\n'
  if (process.argv.includes('--write')) await writeFile(output, data)
  else if ((await readFile(output, 'utf8')) !== data)
    throw Error('Stale entrance review. Check the changed drawing, network and paths before rebuilding.')
}
console.log('Checked ' + stops.length + ' hallway stops and trail targets. Exterior access remains unverified.')
