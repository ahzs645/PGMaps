// The walking statistics' own copy of the public network (src/pages/dev-indoor-maps/campus-stats.bin).
// Run without arguments to check the packet, or with --write to replace it.
//
// The graph, its access rules and the room directory are read from the OpenIndoorMaps revision that
// visitor.json pins, through Git, so the sibling checkout can be on any branch. The Sport Centre, the
// Forestry Laboratory, the lower corridors and the doors come from the page's own modules, so the
// packet must be rebuilt when one of them changes. campusStats.test.ts compares the result with the
// packaged directions.
import { execFileSync } from 'node:child_process'
import console from 'node:console'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { decodeOpenIndoorDrawing, projectOpenIndoorPoint } from '@pgmaps/geo-toolkit/indoor'
import { unzipSync } from 'fflate'
import { createServer } from 'vite'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const host = join(root, 'src/pages/dev-indoor-maps')
const output = join(host, 'campus-stats.bin')
const local = (name) => JSON.parse(readFileSync(join(host, name), 'utf8'))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const mm = (metres) => Math.round(metres * 1000)

const { revision, sha256: visitorHash } = local('visitor.json')
const sibling = resolve(root, process.env.OPENINDOORMAPS_DIR || '../openindoormaps')
const pinned = (path) =>
  execFileSync('git', ['show', `${revision}:app/campus-map/${path}`], { cwd: sibling, maxBuffer: 1 << 28 })
const networkBytes = pinned('network.json')
const db = JSON.parse(networkBytes)
const [manifest, visitorPlaces, scene, directory] = [
  'manifest.json',
  'scene/places.json',
  'scene/scene.json',
  'directory.json',
].map((path) => JSON.parse(pinned(path)))
const visitorZip = readFileSync(join(root, 'scripts/indoor-maps/visitor.zip'))
const doors = local('entrances.json')
const approaches = local('approaches.json')
if (
  sha256(networkBytes) !== manifest.network ||
  [db, scene, directory, doors, approaches].some((file) => file.graph !== manifest.graph) ||
  [doors, approaches].some((file) => file.outline !== scene.outline) ||
  directory.items.length !== visitorPlaces.length ||
  sha256(visitorZip) !== visitorHash
)
  throw Error('Check the pinned graph, directory and drawing revisions.')

const server = await createServer({
  root,
  configFile: false,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  resolve: {
    alias: { '@pgmaps/geo-toolkit': join(root, 'packages/geo-toolkit/src'), '@': join(root, 'src') },
  },
})
try {
  const load = (name) => server.ssrLoadModule('/src/pages/dev-indoor-maps/' + name)
  const { campusStats, packDeltas, statKinds } = await load('campusStats.ts')
  const { connections, destinations, facilityPaths, levels } = await load('facilityRoutes.ts')
  const { sportRoom } = await load('sportCentre.ts')
  const { lowerHalls, onCampus } = await load('lowerFloors.ts')
  const { lowerLine } = await load('lowerJourney.ts')
  const { entranceCandidates, entranceDescent, entranceThreshold } = await load('entrances.ts')
  const { storeyElevation, storeyName, venueNames, venueOf } = await load('mapFloors.ts')
  const { levelFloors } = await load('tripShape.ts')
  const { roomLabel } = await load('roomLabels.ts')
  const { isStairNumber } = await load('modelNumbers.ts')
  const { drawingColours } = await load('presentation.ts')
  const { checkLinks } = await load('campusRules.ts')
  const ground = local('campus-ground.json')

  const kind = Object.fromEntries(statKinds.map((name, i) => [name, i]))
  const storeys = ['B', '1', '2', '3', '4', ...Object.keys(levels)]
  const nodes = []
  const edges = []
  function addNode(storey, x, z, height) {
    const index = storeys.indexOf(storey)
    if (index < 0 || ![x, z, height].every(Number.isFinite)) throw Error('Invalid network point')
    return nodes.push([index, mm(x), mm(z), mm(height)]) - 1
  }
  function addEdge(from, to, length, name, via = []) {
    if (from === to || !(length > 0) || kind[name] === undefined) throw Error('Invalid network link')
    edges.push([Math.min(from, to), Math.max(from, to), mm(length), kind[name], from < to ? via : [...via].reverse()])
  }

  // The main building. Checked stairs are left out: the page's directions never turn them on.
  const names = {
    walk: 'level',
    door: 'level',
    opening: 'level',
    ramp: 'level',
    'local-steps': 'steps',
    sill: 'steps',
    stairs: 'stairs',
    elevator: 'lift',
  }
  const storeyOf = (vertex) => levelFloors[db.levels[db.v[vertex][2]][0]]
  function drawn(x, y, height, storey) {
    const [east, up, south] = projectOpenIndoorPoint([x, -y, height], scene.transform, 0, 0)
    return [east, south, ground.floor1 + up + 0.1 - storeyElevation(storey)]
  }
  const used = new Set([...db.e.flatMap((e) => [e.a, e.b]), ...db.places.flatMap((p) => p.d)])
  const nodeOf = new Map()
  for (const vertex of [...used].sort((a, b) => storeyOf(a).localeCompare(storeyOf(b)) || a - b)) {
    const [x, y, level] = db.v[vertex]
    const storey = storeyOf(vertex)
    nodeOf.set(vertex, addNode(storey, ...drawn(x, y, db.levels[level][1], storey)))
  }
  const lifts = new Map()
  const checked = new Set(local('confirmed-lifts.json'))
  for (const e of db.e) {
    const change = e.change == null ? undefined : db.t[e.change]
    const name = names[e.k]
    if (!name || (change && change.k !== e.k) || e.checked) throw Error('Review network link ' + e.sourceIndex)
    const [a, b] = [e.a, e.b].map((v) => nodeOf.get(v))
    const storey = storeyOf(e.a)
    const level = storey === storeyOf(e.b)
    const via = level
      ? (e.via ?? []).map(([x, y], i) => drawn(x, y, e.z?.[i + 1] ?? db.levels[db.v[e.a][2]][1], storey).map(mm))
      : []
    // Also one that has been checked since: the directions still take it only where nothing else joins two places.
    addEdge(a, b, e.m, name === 'lift' && change.uncertain ? 'unconfirmed lift' : name, via)
    if (name === 'lift')
      for (const vertex of [e.a, e.b]) {
        const confirmed = !change.uncertain || checked.has(change.name) || lifts.get(vertex)?.confirmed === true
        lifts.set(vertex, { id: change.id, name: change.name, confirmed })
      }
  }

  // Our own links (link-edits.json), which the page's directions join to the same points.
  const added = checkLinks(local('link-edits.json'))
  if (added.problems.length) throw Error('Check link-edits.json: ' + added.problems[0].message)
  for (const { id, floor, from, to } of added.items) {
    const index = storeys.indexOf(floor)
    const [a, b] = [from, to].map(([x, z]) =>
      nodes.findIndex(([storey, u, v]) => storey === index && Math.hypot(u - mm(x), v - mm(z)) <= 50),
    )
    if (a < 0 || b < 0) throw Error('No network points for the added link ' + id)
    const [[, ax, az], [, bx, bz]] = [nodes[a], nodes[b]]
    addEdge(a, b, Math.hypot(ax - bx, az - bz) / 1000, 'level')
  }

  // The visitor's directory. The solver refuses the area over the theatre seats, 06-213.
  const stops = new Map(db.places.map((p) => [p.key, p]))
  const places = visitorPlaces.map(({ key, number, floor }, i) => {
    const [title, building, x, z] = directory.items[i]
    const stop = stops.get(key)
    if (!stop) throw Error('Missing stop for ' + number)
    return {
      key,
      number,
      floor,
      title,
      building,
      x,
      z,
      stop,
      entries: stop.volumeOnly ? [] : stop.d.map((v) => nodeOf.get(v)),
    }
  })
  function pick(number, floor) {
    const chosen = scene.duplicateTargets.find((t) => t.number === number && t.floor === floor)
    const place = places.find((p) => (chosen ? p.key === chosen.key : p.number === number && p.floor === floor))
    if (!place?.entries.length) throw Error('Missing stop for ' + number)
    return place
  }
  /**
   * A title that says what a room is for. Any other could be a person's name, so it never reaches the
   * packet. campusStats.test.ts lists every word that does.
   */
  const purposeOf = (title) =>
    /\b(labs?|laboratory|hub|centre|cent(er|re)|areas?|space|room|rooms|theatre|classroom|seminar|office|offices|storage|stores?|study|lounge|commons?|kitchen|kitchenette|coffee|reception|counsell?or|exam|meeting|kits?|waste|solvents|gass?es|receiving|repair|workstation|mailroom|filing|file|print|copy|photocopy|equip|equipment|washing|autoclave|goods|gym|gymnasium|studio|court|track|field house|training|physiotherapy|agora|atrium|plaza|rotunda|senate|theatre|gallery|herbarium|nucleus|chaplaincy|cashiers|bookstore|hall|collections?|desk|support|testing|processing|isolation|projection|computing|saftey|events?|reserves|carrels|recycling|material|microscopy|first aid|food|grab'n go|waiting|mpl|gss|ama|workspace|sport)\b/i.test(
      title,
    )
      ? title
      : 'Room'
  const row = ({ key, number, title, building, floor, x, z, entries }, name = purposeOf(title)) => [
    key,
    number,
    name,
    building,
    storeys.indexOf(floor),
    x,
    z,
    entries,
  ]
  const rank = (number, title) => roomLabel(number, title).rank
  /** Somewhere a person can be, rather than a passage, plant or a washroom itself. */
  const isRoom = (number, title) =>
    !/lobby|foyer|landing|corridor/i.test(title) && !['never', 'amenity'].includes(rank(number, title))
  /** Somewhere for things rather than people, so its walk says nothing about the campus. */
  const isStore = (title) =>
    !/^cardio|lab$|office|kitchen/i.test(title) &&
    /storage|\bstores\b|solvent|\bacids\b|\bbases\b|gass?es|gas\b|hazardous|radio active|spill|recycling|receiving|dry goods|freezer|cold room|equip|in process|material collection|autoclave|glass wash|projection/i.test(
      title,
    )
  function washroomName(title) {
    if (/all gender/i.test(title)) return 'All-gender washroom'
    if (/^(womens|female)\b/i.test(title)) return "Women's washroom"
    if (/^(mens|male)\b/i.test(title)) return "Men's washroom"
    return title.startsWith('Washroom · ') ? title : 'Washroom'
  }
  const listed = places.filter((p) => isRoom(p.number, p.title))
  const rooms = listed.filter((p) => !isStore(p.title)).map((p) => row(p))
  const others = listed.filter((p) => isStore(p.title)).map((p) => row(p))
  const targets = { washroom: [], exit: [], lift: [], stairs: [] }
  for (const place of places) {
    // Permission marks a controlled section, such as the washroom at 04-115.
    if (!place.entries.length || place.stop.status === 'Permission') continue
    if (rank(place.number, place.title) === 'amenity') targets.washroom.push(row(place, washroomName(place.title)))
    if (isStairNumber(place.number)) targets.stairs.push(row(place, 'Stairs'))
  }
  for (const [vertex, { id, name, confirmed }] of lifts) {
    const entry = nodeOf.get(vertex)
    const [storey, x, z] = nodes[entry]
    const labelled = places.find((p) => p.title === 'Elevator' && p.entries.includes(entry))
    const building = db.buildings[vertex] || /^unbc-(\d\d)/.exec(id)?.[1]
    if (!building) throw Error('Missing building for ' + name)
    targets.lift.push([
      labelled?.key ?? id + ':' + storeys[storey],
      labelled?.number ?? '',
      confirmed ? name : name + ' · landing not confirmed',
      building,
      storey,
      x,
      z,
      [entry],
    ])
  }

  // The lower corridors of the Library and Building 09, each a tree with its own ways up.
  const halls = lowerHalls.map((hall) => {
    const first = nodes.length
    const ids = new Map()
    for (const [id, [x, y]] of Object.entries(hall.nodes)) {
      const [[east, south, height]] = lowerLine(hall, 'B', [[x, y]]).points
      ids.set(id, addNode('B', east, south, height))
    }
    for (const [id, [x, y, parent, label]] of Object.entries(hall.nodes)) {
      if (parent) {
        const [u, v] = hall.nodes[parent]
        addEdge(ids.get(id), ids.get(parent), Math.hypot(x - u, y - v), 'level')
      }
      const [east, south] = onCampus(hall, [x, y])
      const place = [id, hall.building, storeys.indexOf('B'), mm(east), mm(south), [ids.get(id)]]
      const [number, ...where] = place
      if (/stairs$/i.test(label ?? '')) targets.stairs.push(['lower-' + id, number, 'Stairs', ...where])
      else if (label === 'Door') rooms.push(['lower-' + id, number, 'Room', ...where])
    }
    const landings = hall.transfers.map(({ foot, stairs, via, upper }) => {
      const line = lowerLine(hall, '1', upper)
      if (!stairs) {
        const [storey, x, z] = nodes[ids.get(foot)]
        const name = hall.building === '05' ? 'Library lift' : 'Building 09 lift'
        targets.lift.push([`lower-lift:${via}`, '', name, hall.building, storey, x, z, [ids.get(foot)]])
      }
      return {
        foot: ids.get(foot),
        stairs: !!stairs,
        upper: line.points.flat().map(mm),
        storey: storeys.indexOf('1'),
        length: mm(upper.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - upper[i][0], y - upper[i][1]), 0)),
        entries: pick(via, '1').entries,
      }
    })
    return { nodes: [first, nodes.length], landings }
  })

  // The Sport Centre and the laboratory, from the lines their directions draw. Lines that meet share a point.
  const facilityNodes = new Map()
  function facilityNode(level, [x, z]) {
    const id = [level, x, z].join()
    if (!facilityNodes.has(id)) facilityNodes.set(id, addNode(level, x, z, 0.1))
    return facilityNodes.get(id)
  }
  const facilityDoors = []
  for (const { level, points, rise, kind: use } of facilityPaths()) {
    if (points.length < 2 || rise) continue
    const [a, b] = [points[0], points.at(-1)].map((p) => facilityNode(level, p))
    const length = points.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - points[i][0], z - points[i][1]), 0)
    addEdge(
      a,
      b,
      length,
      'level',
      points.slice(1, -1).map(([x, z]) => [mm(x), mm(z), 100]),
    )
    if (use === 'entrances') facilityDoors.push([level, points[0], a])
  }
  const seen = new Set()
  for (const level of Object.keys(levels))
    for (const { id, title, kind: how, at, to } of connections(level)) {
      const other = connections(to).find((c) => c.id === id)
      const stairs = how === 'stairs'
      const place = [level.slice(0, 2), storeys.indexOf(level), mm(at[0]), mm(at[1]), [facilityNode(level, at)]]
      // Two flights can share a landing, as at the Central stair on Main.
      const list = stairs ? targets.stairs : targets.lift
      if (!list.some((t) => t[4] === place[1] && t[7][0] === place[4][0]))
        list.push([`${id}:${level}`, '', title, ...place])
      if (seen.has(id)) continue
      seen.add(id)
      // The lengths in facilityRoutes.ts: 8 m a level by stairs and 4 m by lift.
      const rise = Math.abs(Number(level.at(-1)) - Number(to.at(-1)))
      addEdge(
        facilityNode(level, at),
        facilityNode(to, other.at),
        rise * (stairs ? 8 : 4),
        stairs ? 'stairs' : 'sport lift',
      )
    }
  for (const { id, level, at, name } of destinations) {
    const title = name.replace(/ entrance$/, '')
    const place = [id.slice(0, 2), storeys.indexOf(level), mm(at[0]), mm(at[1]), [facilityNode(level, at)]]
    if (rank(id, title) === 'amenity') targets.washroom.push([id, id, washroomName(title), ...place])
    else if (isRoom(id, title)) rooms.push([id, id, title, ...place])
  }

  // Ways out: every door joined to the outdoor walking network, once for each indoor stop. The walk
  // goes on from that stop to the outer sill, over the same thresholds and stairs as the directions.
  for (const candidate of entranceCandidates({ approaches })) {
    const { room, indoorRoom, floor, building, descent } = candidate
    const stop = pick(indoorRoom ?? room, descent ? '1' : floor)
    const flights = [...entranceDescent(candidate)].reverse()
    const lines = flights.map(({ line }) => [line.storey, [...line.points].reverse()])
    const threshold = entranceThreshold(candidate).points
    if (flights.length) lines.at(-1)[1].push(...threshold.slice(1))
    else lines.push([floor, threshold])
    const [x, z] = threshold.at(-1)
    const place = [
      stop.key,
      descent ? room : (indoorRoom ?? room),
      building + ' entrance',
      room.slice(0, 2),
      storeys.indexOf(floor),
      mm(x),
      mm(z),
      stop.entries,
      {
        length: mm(
          flights.reduce((sum, f) => sum + f.metres, 0) +
            threshold
              .slice(1)
              .reduce((sum, [u, v], i) => sum + Math.hypot(u - threshold[i][0], v - threshold[i][1]), 0),
        ),
        stairs: flights.length > 0,
        lines: lines.map(([storey, points]) => [storeys.indexOf(storey), points.flat().map(mm)]),
      },
    ]
    // Two doors of one lobby, as at 07-217, share a stop. The closer one is always the way out.
    const twin = targets.exit.findIndex((t) => t[0] === stop.key)
    if (twin < 0) targets.exit.push(place)
    else if (targets.exit[twin][8].length > place[8].length) targets.exit[twin] = place
  }
  for (const [level, at, entry] of facilityDoors) {
    const sport = level.startsWith('14')
    // The laboratory's directions name the lobby just inside this door.
    const key = sport ? sportRoom : '11-121'
    const name = sport ? 'Northern Sport Centre entrance' : 'Enhanced Forestry Laboratory entrance'
    targets.exit.push([key, key, name, key.slice(0, 2), storeys.indexOf(level), mm(at[0]), mm(at[1]), [entry]])
  }

  // Closed rooms, so a point is joined to the network by its own door or across open floor only.
  // A room with hallway lines through it is open floor, whatever the drawing calls it.
  const inside = (rings, x, z) =>
    rings.reduce((odd, ring) => {
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
        if (
          ring[i + 1] > z !== ring[j + 1] > z &&
          x < ring[i] + ((z - ring[i + 1]) * (ring[j] - ring[i])) / (ring[j + 1] - ring[i + 1])
        )
          odd = !odd
      return odd
    }, false)
  const samples = storeys.map(() => [])
  const strokes = storeys.map(() => [])
  for (const [a, b, , how, via] of edges) {
    if (how !== kind.level || nodes[a][0] !== nodes[b][0]) continue
    const line = [nodes[a].slice(1), ...via, nodes[b].slice(1)]
    for (let i = 1; i < line.length; i++) {
      const [x, z] = line[i - 1]
      strokes[nodes[a][0]].push([x, z, line[i][0], line[i][1]])
      const [dx, dz] = [line[i][0] - x, line[i][1] - z]
      const steps = Math.ceil(Math.hypot(dx, dz) / 250)
      for (let k = 0; k < steps; k++)
        samples[nodes[a][0]].push([x + (dx * (k + 0.5)) / steps, z + (dz * (k + 0.5)) / steps])
    }
  }
  /** Drop corners within 3 cm of the line through their neighbours. */
  function simplify(ring, tolerance = 30) {
    const points = Array.from({ length: ring.length / 2 }, (_, i) => [ring[i * 2], ring[i * 2 + 1]])
    const away = ([x, z], [ax, az], [bx, bz]) =>
      Math.abs((bx - ax) * (az - z) - (ax - x) * (bz - az)) / (Math.hypot(bx - ax, bz - az) || 1)
    const kept = []
    const spans = [[0, points.length]]
    while (spans.length) {
      const [from, to] = spans.pop()
      const [first, last] = [points[from], points[to % points.length]]
      const round = first[0] === last[0] && first[1] === last[1]
      let [far, at] = [0, -1]
      for (let i = from + 1; i < to; i++) {
        const d = round ? Math.hypot(points[i][0] - first[0], points[i][1] - first[1]) : away(points[i], first, last)
        if (d > far) [far, at] = [d, i]
      }
      if (far > tolerance) spans.push([at, to], [from, at])
      else kept.push(first)
    }
    return (kept.length < 3 ? points : kept).flat()
  }
  // Centimetres place a wall well enough to tell which side of it a point is on.
  const packed = (ring) => ring.map((v) => Math.round(v / 10)).map((v, i, all) => v - (i > 1 ? all[i - 2] : 0))
  const areas = []
  function addArea(storey, entries, rings, ways) {
    const index = storeys.indexOf(storey)
    // Three metres of line is a way through. A door's own approach is shorter.
    if (samples[index].filter(([x, z]) => inside(rings, x, z)).length >= 12) return false
    areas.push([
      index,
      entries,
      rings.map((ring) => packed(simplify(ring))),
      ...(ways?.length ? [ways.map(packed)] : []),
    ])
    return true
  }

  // The floor round the hallway lines, on a 5 cm grid: what the drawings paint as a walkway, a doorway,
  // stairs or an open room. Walls and closed rooms are the gaps in it.
  const cell = 50
  function grid(storey) {
    const lines = strokes[storeys.indexOf(storey)]
    const limits = (at) => {
      const all = lines.flatMap((line) => [line[at], line[at + 2]])
      return [all.reduce((a, b) => Math.min(a, b)) - 40_000, all.reduce((a, b) => Math.max(a, b)) + 40_000]
    }
    const [[x0, x1], [z0, z1]] = [limits(0), limits(1)]
    const wide = Math.ceil((x1 - x0) / cell)
    const deep = Math.ceil((z1 - z0) / cell)
    const cells = new Uint8Array(wide * deep)
    /** Fills by the even-odd rule, at the centre of each cell. */
    function fill(rings, value) {
      const zs = rings.flatMap((ring) => ring.filter((_, i) => i % 2))
      const [low, high] = [zs.reduce((a, b) => Math.min(a, b)), zs.reduce((a, b) => Math.max(a, b))]
      for (let row = Math.max(0, Math.ceil((low - z0) / cell - 0.5)); row < deep; row++) {
        const z = z0 + (row + 0.5) * cell
        if (z > high) break
        const cuts = []
        for (const ring of rings)
          for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
            if (ring[i + 1] > z !== ring[j + 1] > z)
              cuts.push(ring[i] + ((z - ring[i + 1]) * (ring[j] - ring[i])) / (ring[j + 1] - ring[i + 1]))
        cuts.sort((a, b) => a - b)
        for (let i = 0; i + 1 < cuts.length; i += 2) {
          const from = Math.max(0, Math.ceil((cuts[i] - x0) / cell - 0.5))
          const to = Math.min(wide - 1, Math.floor((cuts[i + 1] - x0) / cell - 0.5))
          if (to >= from) cells.fill(value, row * wide + from, row * wide + to + 1)
        }
      }
    }
    const at = (x, z) => {
      const [column, row] = [Math.floor((x - x0) / cell), Math.floor((z - z0) / cell)]
      return column < 0 || row < 0 || column >= wide || row >= deep ? -1 : row * wide + column
    }
    /** Outlines of the parts that hold a hallway line, without posts and other small gaps. */
    function rings() {
      const pending = []
      const reach = (i) => i >= 0 && cells[i] === 1 && ((cells[i] = 2), pending.push(i))
      for (const [x, z, u, v] of lines)
        for (let k = 0, n = Math.ceil(Math.hypot(u - x, v - z) / cell) || 1; k <= n; k++)
          reach(at(x + ((u - x) * k) / n, z + ((v - z) * k) / n))
      while (pending.length) {
        const i = pending.pop()
        const column = i % wide
        if (column) reach(i - 1)
        if (column < wide - 1) reach(i + 1)
        reach(i - wide)
        reach(i + wide < cells.length ? i + wide : -1)
      }
      // Each side of a filled cell that faces a gap, walked with the floor on the right.
      const filled = (column, row) =>
        column >= 0 && row >= 0 && column < wide && row < deep && cells[row * wide + column] === 2
      const next = new Map()
      const corner = (column, row) => row * (wide + 1) + column
      const side = (a, b) => next.set(a, [...(next.get(a) ?? []), b])
      for (let row = 0; row < deep; row++)
        for (let column = 0; column < wide; column++) {
          if (!filled(column, row)) continue
          if (!filled(column, row - 1)) side(corner(column, row), corner(column + 1, row))
          if (!filled(column + 1, row)) side(corner(column + 1, row), corner(column + 1, row + 1))
          if (!filled(column, row + 1)) side(corner(column + 1, row + 1), corner(column, row + 1))
          if (!filled(column - 1, row)) side(corner(column, row + 1), corner(column, row))
        }
      const outlines = []
      for (const start of next.keys())
        while (next.get(start)?.length) {
          const ring = []
          let from = start
          do {
            ring.push(x0 + (from % (wide + 1)) * cell, z0 + Math.floor(from / (wide + 1)) * cell)
            from = next.get(from).pop()
          } while (from !== start)
          let area = 0
          for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2)
            area += (ring[j] * ring[i + 1] - ring[i] * ring[j + 1]) / 2
          if (Math.abs(area) > 500_000) outlines.push(packed(simplify(ring, 60)))
        }
      return outlines
    }
    return { fill, rings, at: (x, z) => cells[at(x, z)] === 1 }
  }
  const open = []
  const tiles = unzipSync(visitorZip, { filter: ({ name }) => /^assets\/[B1-4]-.*\.bin$/.test(name) })
  const paints = new Set(
    [drawingColours.walkway, drawingColours.opening, drawingColours.stairs, drawingColours.treads].map((c) =>
      parseInt(c.slice(1), 16),
    ),
  )
  function paint({ positions, colors, indices }, fill) {
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.subarray(i, i + 3)
      const y = positions[3 * a + 1]
      if (!paints.has((colors[3 * a] << 16) | (colors[3 * a + 1] << 8) | colors[3 * a + 2])) continue
      if (Math.abs(positions[3 * b + 1] - y) > 0.005 || Math.abs(positions[3 * c + 1] - y) > 0.005) continue
      fill([[a, b, c].flatMap((v) => [positions[3 * v] * 1000, positions[3 * v + 2] * 1000])], 1)
    }
  }
  for (const floor of ['B', '1', '2', '3', '4']) {
    const raw = gunzipSync(readFileSync(join(host, `floor-details-${floor}.bin`)))
    const end = 4 + raw.readUInt32LE(0)
    const { rooms: drawnRooms, cells, coveredCells = [] } = JSON.parse(raw.subarray(end))
    const { fill, rings: outlines } = grid(floor)
    const tile = Object.keys(tiles).find((path) => path.startsWith(`assets/${floor}-`))
    paint(decodeOpenIndoorDrawing(gunzipSync(tiles[tile])), fill)
    // The basement's lower corridors are drawn only in the page's own cutaway.
    if (floor === 'B') paint(decodeOpenIndoorDrawing(new Uint8Array(raw.subarray(4, end))), fill)
    const lower = new Map(rooms.filter((r) => r[0].startsWith('lower-') && floor === 'B').map((r) => [r[1], r[7]]))
    const stopsOf = new Map(places.filter((p) => p.floor === floor).map((p) => [p.number, p.entries]))
    // A label outside its own outline, or without one, names the unnumbered room it stands in.
    const loose = places.filter(
      (p) => p.floor === floor && !(drawnRooms[p.number] && inside(drawnRooms[p.number][1], p.x, p.z)),
    )
    const named = (rings) => [...new Set(loose.filter((p) => inside(rings, p.x, p.z)).flatMap((p) => p.entries))]
    // Closed rooms are raised by a multiple of 100 mm above the slab. Open floor lies 25 mm over it.
    const covered = new Set(coveredCells)
    const drawn = [
      ...Object.entries(drawnRooms).map(([number, [height, rings]]) => [
        height,
        rings,
        stopsOf.get(number) ?? lower.get(number),
      ]),
      ...cells.flatMap(([, height, , , rings], i) => (covered.has(i) ? [] : [[height, rings]])),
    ]
    const closed = []
    for (const [height, rings, entries = named(rings)] of drawn) {
      const shut = height % 100 === 0
      // An open room is left by its own stop too, but does not hide what is behind it.
      const kept = (shut || entries.length > 0) && addArea(floor, entries, rings)
      if (shut && kept) closed.push(rings)
      else fill(rings, 1)
    }
    for (const rings of closed) fill(rings, 0)
    open.push(outlines())
  }
  const facilityCells = local('facility-cells.json')
  for (const { id: level, fill: slab, walls, doors: openings } of local('facility-floors.json').floors) {
    const { cells, walls: added, doors: addedDoors, passages, omitWalls } = facilityCells[level]
    const { fill, rings: outlines, at } = grid(level)
    const shapes = (flat, corners, unit) =>
      Array.from({ length: flat.length / (2 * corners) }, (_, i) =>
        flat.slice(2 * corners * i, 2 * corners * (i + 1)).map((v) => unit * v),
      )
    // Plans are in decimetres and the reviewed fills at their doorways in millimetres.
    for (const triangle of shapes(slab, 3, 100)) fill([triangle], 1)
    for (const { rings, use: purpose } of cells) if (purpose === 'walkway') fill(rings, 1)
    const standing = shapes(walls, 4, 100).filter((_, i) => !omitWalls.includes(i))
    for (const wall of [...standing, ...shapes(added, 4, 100)]) fill([wall], 0)
    for (const triangle of shapes(passages, 3, 1)) fill([triangle], 1)
    const closed = []
    // Doors as [middle, a step to one side, a step to the other], and the closed rooms beside them.
    const spans = [...openings, ...addedDoors].map((v) => 100 * v)
    const sills = Array.from({ length: spans.length / 4 }, (_, i) => {
      const [x, z, u, v] = spans.slice(4 * i, 4 * i + 4)
      const [dx, dz] = [((v - z) / Math.hypot(u - x, v - z)) * 500, ((x - u) / Math.hypot(u - x, v - z)) * 500]
      const middle = [(x + u) / 2, (z + v) / 2]
      return [middle, [middle[0] + dx, middle[1] + dz], [middle[0] - dx, middle[1] - dz]]
    })
    for (const { number, rings, use: purpose } of cells) {
      const place = destinations.find((d) => d.id === number)
      const entries = place ? [facilityNode(level, place.at)] : []
      closed.push({
        rings,
        entries,
        purpose,
        shut: samples[storeys.indexOf(level)].filter(([x, z]) => inside(rings, x, z)).length < 12,
      })
    }
    for (const { rings, shut } of closed) if (shut) fill(rings, 0)
    /**
     * From a room without a stop of its own: through its doors to open floor. Change rooms open into one
     * another. Nowhere else does a walk pass through a room, since the directions never do.
     */
    function waysOut(room) {
      const best = new Map()
      const ways = []
      const pending = [{ room, points: [], long: 0 }]
      while (pending.length) {
        pending.sort((a, b) => a.long - b.long)
        const { room: here, points, long } = pending.shift()
        for (const [middle, ...sides] of sills) {
          const inner = sides.find(([x, z]) => inside(here.rings, x, z))
          if (!inner || points.some((p) => p === middle)) continue
          const [x, z] = sides.find((s) => s !== inner)
          const total =
            long + (points.length ? Math.hypot(middle[0] - points.at(-1)[0], middle[1] - points.at(-1)[1]) : 0)
          const beyond = closed.find((c) => c.shut && c !== here && inside(c.rings, x, z))
          const way = [...points, middle]
          if (beyond) {
            if (beyond === room || beyond.purpose !== 'change' || total >= (best.get(beyond) ?? Infinity)) continue
            best.set(beyond, total)
            pending.push({ room: beyond, points: way, long: total })
          } else if (at(x, z)) ways.push([...way, [x, z]].flat())
        }
      }
      return ways
    }
    for (const room of closed)
      if (room.shut) addArea(level, room.entries, room.rings, room.entries.length ? [] : waysOut(room))
    open[storeys.indexOf(level)] = outlines()
  }

  // The stairs a trip can take: the ones beside each landing of a flight, and those at the foot of a
  // lower corridor's. A numbered stair's own stop is often its hallway door, a few metres from the landing.
  const taken = new Set(lowerHalls.flatMap((h) => h.transfers.flatMap((t) => (t.stairs ? ['lower-' + t.stairs] : []))))
  for (const [a, b, , how] of edges)
    for (const n of how === kind.stairs ? [a, b] : []) {
      const [storey, x, z] = nodes[n]
      const away = (t) => Math.hypot(t[5] - x, t[6] - z)
      const near = targets.stairs.filter((t) => t[4] === storey && away(t) < 8000).sort((t, u) => away(t) - away(u))[0]
      if (!near) throw Error('Missing stairs at a landing on ' + storeys[storey])
      taken.add(near[0])
    }
  const openStairs = targets.stairs.flatMap(([key], i) => (taken.has(key) ? [i] : []))

  // Links in order, for smaller differences.
  const order = [...edges].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const buildings = { 11: venueNames['11'], 14: venueNames['14'] }
  const guide = local('guide.json').directory.entries
  for (const id of ['03', '04', '05', '06', '07', '08', '09', '10']) {
    const lines = guide.find((e) => e.id === 'b' + Number(id))?.lines
    if (!lines) throw Error('Missing name for building ' + id)
    buildings[id] = id + ' · ' + lines[0]
  }
  const packet = {
    graph: db.graph,
    outline: scene.outline,
    storeys,
    storeyNames: storeys.map(
      (s) => (venueOf(s) === 'main' ? '' : venueNames[venueOf(s)].slice(5) + ' · ') + storeyName(s),
    ),
    buildings,
    nodes: {
      storey: nodes.map((n) => n[0]),
      x: packDeltas(nodes.map((n) => n[1])),
      z: packDeltas(nodes.map((n) => n[2])),
      height: nodes.map((n) => n[3]),
    },
    edges: {
      from: packDeltas(order.map((e) => e[0])),
      to: order.map((e) => e[1] - e[0]),
      length: order.map((e) => e[2]),
      kind: order.map((e) => e[3]),
      via: Object.fromEntries(order.flatMap((e, i) => (e[4].length ? [[i, e[4].flat()]] : []))),
    },
    halls,
    rooms,
    others,
    targets,
    openStairs,
    areas,
    open,
    furthest: {},
  }
  const began = performance.now()
  packet.furthest = campusStats(packet).findFurthest()
  console.log(
    `${nodes.length} points, ${edges.length} links, ${rooms.length} rooms, ${others.length} others, ${areas.length} closed rooms. ` +
      `${Object.keys(packet.furthest).length} longest walks in ${((performance.now() - began) / 1000).toFixed(1)} s.`,
  )
  const body = JSON.stringify(packet)
  if (process.argv.includes('--write')) writeFileSync(output, gzipSync(body, { level: 9 }))
  else if (gunzipSync(readFileSync(output)).toString() !== body)
    throw Error('Stale walking statistics. Check the changed network, doors or rooms, then run this with --write.')
  console.log('campus-stats.bin holds ' + readFileSync(output).length + ' bytes.')
} finally {
  await server.close()
}
