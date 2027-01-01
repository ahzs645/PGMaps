// Read only the public visitor projection. This cannot verify exterior doors.
import { gzipSync, gunzipSync } from 'node:zlib'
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
  [
    '06-201',
    '2',
    'L11',
    'e0236',
    'Conference Centre',
    'Check the bus loop approach and how it reaches Floor 2.',
    [[9.57, 109.48]],
  ],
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
    'n0303',
    'Research Laboratory',
    'Check the entrance separately from the missing 35.7 m stretch on the trail.',
    [[-38.943, -17.866]],
  ],
  [
    '10-1314',
    '1',
    'L04',
    'n0079',
    'Teaching and Learning Centre',
    'Check the north approach and the change of level on Floor 1.',
    [[10.3, -177.7]],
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
  [
    '03-1052',
    '2',
    'W24',
    'n3403',
    hall,
    'Check the recessed west door under the canopy.',
    [
      [38.81, 125.19],
      [37.9, 125.45],
    ],
    1,
  ],
  [
    '03-1101',
    '2',
    'L03',
    'n0037',
    hall,
    'Confirm the south entrance from the bus loop sidewalk.',
    [
      [64.02, 174.57],
      [64.41, 175.9],
    ],
  ],
  // Both doors face the paved upper walk. The stair stop is on the landing,
  // before the turn through the exterior double doors, with no change of floor.
  [
    '04-260',
    '2',
    'W108',
    'n8847',
    'Research Laboratory',
    'Confirm public access through the Rotunda double doors on their landing over the upper walk.',
    [[-18.85, -12.985]],
  ],
  [
    '04-S202',
    '2',
    'L11',
    'n0253',
    'Research Laboratory',
    'Check re-entry at the stair landing beside 04-246. The doors may be exit only.',
    [
      [-10.894, 34.594],
      [-10.49, 36.296],
      [-9.678, 36.06],
      [-8.45, 35.7],
    ],
    3,
  ],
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
  ['05-180', '1', 'W21', 'n3102', library, 'Check the east entrance beside Ring Road.', [[95.482, -20.646]]],
  ['05-200', '2', 'W103', 'n8827', library, 'Check the hours of the upper doors, on the court.', [[44.12, 19.42]]],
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
    '06-388',
    '3',
    'W25',
    'n3504',
    'Northern University Student Centre',
    'Check the upper west vestibule above the pub and its opening hours.',
    [[-59.874, 118.953]],
  ],
  [
    '07-100',
    '1',
    'W22',
    'n3204',
    agora,
    'Check the north stairs between the Library and the theatre.',
    [[37.028, -38.276]],
  ],
  ['07-201', '1', 'W18', 'n2802', agora, 'Check the set of doors facing the east plaza.', [[47.9, 33.2]]],
  [
    '07-302',
    '1',
    'W19',
    'n2906',
    agora,
    'Check the cafeteria vestibule and the steps at the edge of the plaza.',
    [
      [47.85, 83.23],
      [48.31, 84.91],
      [47.2, 85.81],
      [43.83, 85.8],
      [41.053, 82.961],
    ],
  ],
  [
    '08-156',
    '1',
    'W28',
    'n3801',
    lab,
    'Check the east vestibule at the turnaround. Stay clear of the service drive.',
    [
      [-10.77, -135.08],
      [-8.34, -135.81],
    ],
  ],
  ['08-217', '2', 'W26', 'n3600', lab, 'Check the west door beside the raised link to Building 4.', [[-11.2, -77]]],
  ['08-260', '2', 'W87', 'n8752', lab, 'Check the doors from the court into the link to Building 4.', [[-15.57, -69.79]]],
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
    [
      // Stay on the hall through the east lobby. The south branch goes
      // into the theatre sound lock, behind a full-height partition.
      [29.897, -61.362],
      [33.38, -62.376],
      [35.526, -63],
      [35.753, -62.218],
      // Continue W11 through the centre of the paired doors to its
      // intersection with the existing walk to the stair.
      [37.145, -62.623],
      [38.745, -61.558],
    ],
  ],
  [
    '09-260',
    '1',
    'W12',
    'n2205',
    medical,
    'Check the steps between the east lobby and the double doors beside 09-267. Confirm re-entry.',
    [
      [75.591, -86.66],
      [83.972, -89.115],
    ],
  ],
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
  // Two distinct exits share a single public lounge stop. Keep the
  // review keys separate so either door can be excluded independently.
  [
    '07-217',
    '1',
    'W34',
    'n4405',
    agora,
    'Check the north double doors beside the straight outside stairs.',
    [
      [6.03, 61.85],
      [5.45, 58.7],
      [7.171, 58.192],
    ],
    3,
    'north',
  ],
  [
    '07-217',
    '1',
    'W35',
    'n4503',
    agora,
    'Check the south double doors beside the round outside stairs.',
    [
      [12.95, 66.8],
      [9.07, 69.2],
      [10.15, 72.93],
      [11.358, 72.576],
    ],
    4,
    'south',
  ],
  [
    '10-B500',
    'B',
    'W32',
    'n4204',
    'Teaching and Learning Centre',
    'Watch for vehicles on the service drive. Check the change in level and confirm access at the basement double doors.',
    [[49.814, -162.083]],
  ],
]

// The outer sill is usually the final point before the trail. Count from
// one for paths that continue around a corner outside the door.
function candidate([room, floor, trail, target, building, review, via, sill = via?.length, side]) {
  const matches = places.filter((p) => p.number === room && p.floor === floor)
  const stop = db.places.find((p) => p.key === matches[0]?.key)
  // This shared hall is on a separate basement network. The visitor
  // resolves the indoor leg locally and still checks each destination.
  const basement = room === '10-B500' && floor === 'B' && stop?.status === 'Local' && stop.role === 'Local shared area'
  if (
    (via && !via[sill - 1]) ||
    matches.length !== 1 ||
    (!basement && stop?.status !== 'Direct') ||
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
    room: side ? room + ' ' + side : room,
    indoorRoom: side ? room : undefined,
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
    sill,
  }
}

// A lower bound only. Relax all public segments in both directions, even closed
// and measured links. The visitor still checks access, closures and actual cost.
// Round down and use zero for unknown or unreachable stops.
const fixed = proposed.map(candidate)
const extra = additional.map(candidate)
// 07 Agora LVL 0 and 2. L18 meets the 4.4 m entry. The public graph
// resumes at the hall stop on Floor 1. Keep the stair length separate
// from the distance outside and use the narrow flight beside the seating.
const agoraHall = candidate([
  '07-216', '1', 'L18', 'n0319', agora,
  'Check access and hours at the upper doors. Two flights of stairs lead to the hall.',
  [[-20.049, 72.679], [-22.184, 73.280]],
])
if (Math.hypot(agoraHall.x + 1.3, agoraHall.z - 68.5) > 0.1 || agoraHall.height !== 0)
  throw Error('Recheck the bottom of the Agora stairs.')
extra.push({
  ...agoraHall,
  room: '07-276',
  floor: '2',
  level: '2',
  height: 4.4,
  // The north one of the two single doors.
  x: -22.852,
  z: 73.277,
  role: 'Upper entry',
  indoorDoor: null,
  indoorRoom: agoraHall.room,
  descent: {
    // X, Z and elevation above the model zero, in metres.
    stairs: [
      [-17.946, 72.064, 4.4],
      [-15.095, 71.232, 3],
      [-13.636, 70.806, 3],
      [-14.008, 69.424, 3],
      [-13.038, 69.141, 3],
      [-8.085, 67.696, 0],
    ],
    hall: [[-6.933, 67.36], [agoraHall.x, agoraHall.z]],
  },
})
const stops = [...fixed.filter((stop) => stop.sill), ...extra]
const adjacency = db.v.map(() => [])
for (const { a, b, m } of [...db.e, ...db.checkedEdges]) {
  if (!Number.isFinite(m) || m < 0) throw Error('Invalid edge')
  adjacency[a].push([b, m])
  adjacency[b].push([a, m])
}
const distances = Object.fromEntries(
  db.places.filter((p) => p.d.length && p.status === 'Direct').map((p) => [p.key, []]),
)
for (const stop of stops) {
  const { room, floor, indoorRoom } = stop
  const { key } = places.find((p) => p.number === (indoorRoom ?? room) && p.floor === (stop.descent ? '1' : floor))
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
  // A local corridor has its own connected component. Do not try it as
  // a shortcut to unrelated rooms or send the worker impossible legs.
  if (stop.role === 'Local shared area') {
    const component = db.places.filter(({ d }) => d.some((i) => Number.isFinite(metres[i])))
    if (component.some((p) => p.status !== 'Local')) throw Error('Recheck the local entrance at ' + room)
    stop.localKeys = component.map((p) => p.key)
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

// Public routing geometry for the Developer overlay. Keep the worker's intermediate
// points and split-level rises. No private drawing, room names or element IDs.
const edges = [...db.e, ...db.checkedEdges]
const paths = edges.map(({ a, b, via = [], z }) => {
  const [x, y, start] = db.v[a]
  const [u, v, end] = db.v[b]
  const [from, low] = db.levels[start]
  const [to, high] = db.levels[end]
  const points = [[x, y, low], ...via.map(([i, j], k) => [i, j, z?.[k + 1] ?? low]), [u, v, high]]
  const mm = points.flatMap(([i, j, h]) => {
    const [east, up, south] = projectOpenIndoorPoint([i, -j, h], scene.transform, 0, 0)
    return [east, south, up].map((n) => Math.round(1000 * n))
  })
  return [from, to, mm]
})
// Classify the public graph before discarding its node IDs. The last
// approach to a room usually ends *before* the leaf and is a walk edge.
const atDoor = new Set(db.places.flatMap((p) => (p.doors ?? []).map(([node]) => node)))
const terminal = (id) => atDoor.has(id) && adjacency[id].length === 1
const links = db.v.map(() => new Map())
const doors = []
for (const [i, { a, b, k, flags, change }] of edges.entries()) {
  if (k === 'door' || k === 'sill' || (k === 'walk' && (terminal(a) || terminal(b)))) doors.push(i)
  else if (k === 'walk' && !flags && change == null && db.v[a][2] === db.v[b][2]) {
    links[a].set(b, i)
    links[b].set(a, i)
  }
}

// Only simplify the review overlay. Keep both ends reachable along plain
// walks on the same level, including when several small loops touch.
const alternate = new Set()
function omitBranch(nodes) {
  const segment = nodes.slice(1).map((b, i) => links[nodes[i]].get(b))
  if (segment.includes(undefined) || nodes.slice(1, -1).some((id) => adjacency[id].length !== 2 || atDoor.has(id)))
    throw Error('Review the Agora path branches.')
  for (const i of segment) {
    const { a, b } = edges[i]
    links[a].delete(b)
    links[b].delete(a)
    alternate.add(i)
  }
}
// 07-168 diagonal and the return between 07-149 and 07-153. The end
// stops retain their own independent approaches from the main hall.
omitBranch([2954, 122, 124])
omitBranch([5022, 5085, 5086, 5087, 5088, 5089, 173])
// Prefer the two short sides of a small triangle over the diagonal.
for (const [a, adjacent] of links.entries()) {
  for (const [b, i] of adjacent) {
    if (a >= b || edges[i].m > 10) continue
    for (const [c, j] of links[b]) {
      const k = adjacent.get(c)
      if (k !== undefined && edges[i].m > Math.max(edges[j].m, edges[k].m)) {
        omitBranch([a, b])
        break
      }
    }
  }
}
for (const [first, last] of [
  [2954, 124],
  [5022, 173],
]) {
  const seen = new Set([first])
  for (const x of seen) for (const y of links[x].keys()) seen.add(y)
  if (!seen.has(last)) throw Error('Simplification disconnected an Agora stop.')
}

// Measured door and landing approaches in the Conference Centre. End
// at the opening. These lines grant neither entry nor a floor change.
function passage(start, ...points) {
  const level = 1487353
  if (
    !paths.some(
      ([from, , mm]) =>
        from === level &&
        [0, mm.length - 3].some((i) => mm[i] === start[0] && mm[i + 1] === start[1] && mm[i + 2] === 9100),
    )
  )
    throw Error('Recheck the Conference Centre landing.')
  doors.push(paths.length)
  paths.push([level, level, [start, ...points].flatMap(([x, z]) => [x, z, 9100])])
}
passage([-2479, 110561], [-2994, 110254], [-4274, 109391], [-5645, 108968])
passage([-35698, 123794], [-35536, 123217], [-35000, 121800], [-34574, 120478])
passage([-33450, 124429], [-33287, 123852], [-32973, 122738])
passage([-55513, 120134], [-56140, 122585], [-55220, 122848])
const pathFile = resolve(host, 'indoor-paths.bin')
const body = JSON.stringify({ graph: db.graph, outline: scene.outline, paths, doors, alternate: [...alternate] })
if (process.argv.includes('--write')) await writeFile(pathFile, gzipSync(body))
else if (gunzipSync(await readFile(pathFile)).toString() !== body) throw Error('Rebuild the indoor path overlay.')
console.log('Checked ' + paths.length + ' public indoor segments.')
