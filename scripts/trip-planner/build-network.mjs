// Builds the trip planner's road network from the National Road Network (GeoBase): joins its lines at their
// junctions, thins the bends, reads a height for every point left, and writes one compressed file.
//   curl -O https://geo.statcan.gc.ca/nrn_rrn/bc/nrn_rrn_bc_GPKG.zip && unzip nrn_rrn_bc_GPKG.zip
//   npm run toolkit:build
//   node scripts/trip-planner/build-network.mjs --roads NRN_BC_14_0_GPKG_en.gpkg --cache <folder for terrain tiles>
// The toolkit is built first because the file format is its own (encodeRoadNetwork).
// Not from the Digital Road Atlas: its catalogue entry is "Access Only", so nothing made from it may be published.
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parseArgs } from 'node:util'
import { gzipSync, inflateSync } from 'node:zlib'
import { encodeRoadNetwork } from '../../packages/geo-toolkit/dist/calculations/road-network.js'

const { values } = parseArgs({ options: { roads: { type: 'string' }, cache: { type: 'string' } } })
if (!values.roads || !values.cache) throw new Error('Give both: --roads <file.gpkg> --cache <folder>')
const OUT = 'public/data/trip-planner'

/** In the order the file numbers them. */
const CLASSES = ['freeway', 'highway', 'arterial', 'collector', 'ramp', 'ferry']
/** Local streets, lanes and resource roads are left out: 199,000 of the 264,000 lines. */
const CLASS_OF = {
  Freeway: 'freeway',
  'Expressway / Highway': 'highway',
  Arterial: 'arterial',
  Collector: 'collector',
  Ramp: 'ramp',
}
const FERRY = CLASSES.indexOf('ferry')
const UNPAVED = 1
/** Metres a thinned line may stray from the road, and the longest it may run without a point (and so a height). */
const TOLERANCE = 25
const LONGEST = 500
/** No road runs further than this between junctions: a stop beside a highway needs one near it to start from. */
const REACH = 2500
/** Dead ends shorter than this lead nowhere a trip goes. */
const SPUR = 400
/** The widest gap between two parts of the network that a straight link may join, in metres. */
const GAP = 900
/** Terrain tiles at this zoom are about 45 m a pixel here. */
const ZOOM = 11
const STEP = 60
/** Metres of road each height is averaged over (a Gaussian's sigma): a road cut into a slope is not the slope. */
const SMOOTH = 200

const metresBetween = (a, b) => {
  const squeeze = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180)
  return Math.hypot((b[0] - a[0]) * squeeze, b[1] - a[1]) * 111195
}

// --- Lines and their junctions -------------------------------------------------------------------------
const nodeIds = new Map()
const nodeAt = []
const nodeOf = (p) => {
  const key = `${p[0].toFixed(6)},${p[1].toFixed(6)}`
  let id = nodeIds.get(key)
  if (id === undefined) {
    nodeIds.set(key, (id = nodeAt.length))
    nodeAt.push(p)
  }
  return id
}
const names = ['']
const nameIds = new Map([['', 0]])
const known = (value) => (value && value !== 'None' && value !== 'Unknown' ? value : '')
const nameOf = (row) => {
  const name = known(row.RTNUMBER1) ? `Hwy ${row.RTNUMBER1}` : known(row.RTENAME1EN) || known(row.L_STNAME_C)
  if (!nameIds.has(name)) {
    nameIds.set(name, names.length)
    names.push(name)
  }
  return nameIds.get(name)
}

/** A GeoPackage geometry (a short header, then well-known binary) that is one line. */
function readLine(blob) {
  const bytes = Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength)
  const envelope = [0, 32, 48, 48, 64][(bytes[3] >> 1) & 7]
  const at = 8 + envelope
  if (bytes[at] !== 1 || bytes.readUInt32LE(at + 1) !== 2) throw new Error('Expected a little-endian LineString')
  return Array.from({ length: bytes.readUInt32LE(at + 5) }, (_, i) => [
    bytes.readDoubleLE(at + 9 + i * 16),
    bytes.readDoubleLE(at + 17 + i * 16),
  ])
}

const database = new DatabaseSync(values.roads, { readOnly: true })
const tables = database.prepare('select table_name as name from gpkg_contents').all()
const table = (suffix) => tables.find(({ name }) => name.endsWith(suffix)).name
let edges = []
function add(row, roadClass, flags) {
  const points = readLine(row.geom)
  edges.push({
    from: nodeOf(points[0]),
    to: nodeOf(points.at(-1)),
    points,
    roadClass: CLASSES.indexOf(roadClass),
    name: nameOf(row),
    flags,
    lengthMetres: points.slice(1).reduce((sum, p, i) => sum + metresBetween(points[i], p), 0),
  })
}
const listed = Object.keys(CLASS_OF)
const roads = database.prepare(
  `select geom, ROADCLASS, RTNUMBER1, RTENAME1EN, L_STNAME_C, PAVSTATUS from "${table('ROADSEG')}" where ROADCLASS in (${listed.map(() => '?')})`,
)
for (const row of roads.iterate(...listed)) add(row, CLASS_OF[row.ROADCLASS], row.PAVSTATUS === 'Unpaved' ? UNPAVED : 0)
for (const row of database.prepare(`select geom, RTNUMBER1, RTENAME1EN from "${table('FERRYSEG')}"`).iterate())
  add(row, 'ferry', 0)
console.log(`${edges.length} lines, ${nodeAt.length} junctions`)

/** Which part of the network each junction is in: parts reach none of each other. */
function parts(list) {
  const parent = nodeAt.map((_, i) => i)
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  for (const edge of list) parent[find(edge.from)] = find(edge.to)
  return { find, join: (a, b) => (parent[find(a)] = find(b)) }
}

/**
 * The street from a highway to its ferry ramp, and a few through a town, are local streets,
 * which are left out. A straight link stands in for each: from every ferry's shore end to the
 * nearest road, then wherever two parts of the network come this near each other.
 */
function joinGaps(list) {
  const { find, join } = parts(list)
  const degree = new Map()
  for (const edge of list) for (const node of [edge.from, edge.to]) degree.set(node, (degree.get(node) ?? 0) + 1)
  const onRoad = new Set(list.filter((edge) => edge.roadClass !== FERRY).flatMap((edge) => [edge.from, edge.to]))
  const grid = new Map()
  const cellKey = (x, y) => `${x},${y}`
  const cellAt = ([x, y]) => [Math.floor(x * 50), Math.floor(y * 100)]
  for (const node of degree.keys()) {
    const key = cellKey(...cellAt(nodeAt[node]))
    if (!grid.has(key)) grid.set(key, [])
    grid.get(key).push(node)
  }
  const near = (node, accept) => {
    const [x, y] = cellAt(nodeAt[node])
    let best = null
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const other of grid.get(cellKey(x + i, y + j)) ?? []) {
          const metres = metresBetween(nodeAt[node], nodeAt[other])
          if (metres <= GAP && metres < (best?.metres ?? Infinity) && accept(other)) best = { node, other, metres }
        }
    return best
  }
  const links = []
  const link = ({ node, other, metres }) => {
    join(node, other)
    links.push({
      from: node,
      to: other,
      points: [nodeAt[node], nodeAt[other]],
      roadClass: CLASSES.indexOf('ramp'),
      name: 0,
      flags: 0,
      lengthMetres: metres,
    })
  }
  for (const [node, count] of degree) {
    if (count > 1 || onRoad.has(node)) continue
    const gap = near(node, (other) => onRoad.has(other))
    if (gap) link(gap)
  }
  const gaps = [...degree.keys()].flatMap((node) => near(node, (other) => find(other) !== find(node)) ?? [])
  for (const gap of gaps.sort((a, b) => a.metres - b.metres)) if (find(gap.node) !== find(gap.other)) link(gap)
  console.log(`${links.length} gaps joined, longest ${Math.round(Math.max(...links.map((l) => l.lengthMetres)))} m`)
  return { list: [...list, ...links], count: links.length }
}

function largestPart(list) {
  const { find } = parts(list)
  const sizes = new Map()
  for (const edge of list) sizes.set(find(edge.from), (sizes.get(find(edge.from)) ?? 0) + edge.lengthMetres)
  const ranked = [...sizes].sort((a, b) => b[1] - a[1])
  console.log(
    'largest parts, km:',
    ranked
      .slice(0, 6)
      .map(([, m]) => Math.round(m / 1000))
      .join(', '),
  )
  return list.filter((edge) => find(edge.from) === ranked[0][0])
}

function touching(list) {
  const at = nodeAt.map(() => [])
  for (const edge of list) {
    at[edge.from].push(edge)
    at[edge.to].push(edge)
  }
  return at
}

function pruneSpurs(list) {
  for (;;) {
    const at = touching(list)
    const kept = list.filter(
      (edge) => edge.lengthMetres >= SPUR || (at[edge.from].length > 1 && at[edge.to].length > 1),
    )
    if (kept.length === list.length) return kept
    list = kept
  }
}

/** Joins two lines wherever nothing else meets them and nothing about the road changes. */
function joinThrough(list) {
  const at = touching(list)
  const gone = new Set()
  for (let node = 0; node < nodeAt.length; node++) {
    if (at[node].length !== 2) continue
    const [a, b] = at[node]
    if (a === b || a.roadClass !== b.roadClass || a.name !== b.name || a.flags !== b.flags) continue
    if (a.from === node) flip(a)
    if (b.to === node) flip(b)
    if (a.from === b.to) continue // A loop: it needs both of its junctions.
    a.points = [...a.points, ...b.points.slice(1)]
    a.lengthMetres += b.lengthMetres
    a.to = b.to
    at[b.to][at[b.to].indexOf(b)] = a
    at[node] = []
    gone.add(b)
  }
  return list.filter((edge) => !gone.has(edge))
}
function flip(edge) {
  edge.points.reverse()
  ;[edge.from, edge.to] = [edge.to, edge.from]
}

/** Cuts a long road at the bends nearest to even spacing. A crossing on a ferry stays whole. */
function splitLong(edge) {
  const pieces = edge.roadClass === FERRY ? 1 : Math.ceil(edge.lengthMetres / REACH)
  const out = []
  let points = [edge.points[0]]
  let along = 0
  let begun = 0
  const finish = () => {
    out.push({ ...edge, from: nodeOf(points[0]), to: nodeOf(points.at(-1)), points, lengthMetres: along - begun })
    points = [points.at(-1)]
    begun = along
  }
  for (let i = 1; i < edge.points.length; i++) {
    along += metresBetween(edge.points[i - 1], edge.points[i])
    points.push(edge.points[i])
    const last = i === edge.points.length - 1
    if (last || along >= (edge.lengthMetres * (out.length + 1)) / pieces) finish()
  }
  return out
}

const joined = joinGaps(edges)
// Joined first: a highway in short pieces would otherwise be eaten back from wherever it ends.
edges = joinThrough(pruneSpurs(joinThrough(largestPart(joined.list))))
// Two lines between the same junctions with the same name are a divided road's halves at a crossing: both stay.
edges = edges.filter((edge) => edge.from !== edge.to).flatMap(splitLong)
console.log(
  `${edges.length} roads between junctions, ${Math.round(edges.reduce((s, e) => s + e.lengthMetres, 0) / 1000)} km`,
)

// --- Heights --------------------------------------------------------------------------------------------
const size = 2 ** ZOOM * 256
const pixel = ([lon, lat]) => {
  const sin = Math.sin((lat * Math.PI) / 180)
  return [((lon + 180) / 360) * size, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size]
}
/** Evenly spaced points along a line, its two ends included, with each one's distance. */
function densify(edge) {
  const count = Math.max(1, Math.round(edge.lengthMetres / STEP))
  const out = []
  let i = 0
  let before = 0
  let step = metresBetween(edge.points[0], edge.points[1])
  for (let n = 0; n <= count; n++) {
    const along = (edge.lengthMetres * n) / count
    while (before + step < along && i < edge.points.length - 2) {
      before += step
      i++
      step = metresBetween(edge.points[i], edge.points[i + 1])
    }
    const t = step > 0 ? Math.min(1, (along - before) / step) : 0
    const [a, b] = [edge.points[i], edge.points[i + 1]]
    out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return out
}

/** An 8-bit RGB or RGBA PNG's pixels: all a terrarium tile is. */
function readPng(bytes) {
  let at = 8
  let width = 0
  let channels = 0
  const data = []
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at)
    const type = bytes.toString('latin1', at + 4, at + 8)
    const body = bytes.subarray(at + 8, at + 8 + length)
    if (type === 'IHDR') {
      width = body.readUInt32BE(0)
      channels = { 2: 3, 6: 4 }[body[9]]
      if (width !== 256 || body[8] !== 8 || !channels || body[12]) throw new Error('Unexpected PNG kind')
    } else if (type === 'IDAT') data.push(body)
    at += length + 12
  }
  const raw = inflateSync(Buffer.concat(data))
  const stride = width * channels
  const out = Buffer.alloc(stride * width)
  for (let y = 0; y < width; y++) {
    const filter = raw[y * (stride + 1)]
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? out[y * stride + x - channels] : 0
      const up = y ? out[(y - 1) * stride + x] : 0
      const corner = y && x >= channels ? out[(y - 1) * stride + x - channels] : 0
      let guess = 0
      if (filter === 1) guess = left
      else if (filter === 2) guess = up
      else if (filter === 3) guess = (left + up) >> 1
      else if (filter === 4) {
        const p = left + up - corner
        const [l, u, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)]
        guess = l <= u && l <= c ? left : u <= c ? up : corner
      }
      out[y * stride + x] = raw[y * (stride + 1) + 1 + x] + guess
    }
  }
  const heights = new Float32Array(width * width)
  for (let i = 0; i < heights.length; i++)
    heights[i] = out[i * channels] * 256 + out[i * channels + 1] + out[i * channels + 2] / 256 - 32768
  return heights
}

for (const edge of edges) edge.dense = densify(edge)
const wanted = new Set()
for (const edge of edges)
  for (const p of edge.dense) {
    const [x, y] = pixel(p)
    for (const dx of [-0.5, 0.5])
      for (const dy of [-0.5, 0.5]) wanted.add(`${Math.floor((x + dx) / 256)}/${Math.floor((y + dy) / 256)}`)
  }
const tileFolder = join(values.cache, `terrain-${ZOOM}`)
await mkdir(tileFolder, { recursive: true })
const tiles = new Map()
const queue = [...wanted]
console.log(`${queue.length} terrain tiles`)
await Promise.all(
  Array.from({ length: 24 }, async () => {
    for (let key = queue.pop(); key; key = queue.pop()) {
      const file = join(tileFolder, `${key.replace('/', '-')}.png`)
      for (let attempt = 1; !existsSync(file); attempt++) {
        try {
          const response = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${key}.png`)
          if (!response.ok) throw new Error(`${response.status} for ${key}`)
          await writeFile(file + '.part', Buffer.from(await response.arrayBuffer()))
          await rename(file + '.part', file)
        } catch (error) {
          if (attempt === 5) throw error
          await new Promise((resolve) => setTimeout(resolve, 500 * attempt))
        }
      }
      tiles.set(key, readPng(await readFile(file)))
    }
  }),
)
const cell = (x, y) => tiles.get(`${x >> 8}/${y >> 8}`)[(y & 255) * 256 + (x & 255)]
function height(p) {
  const [px, py] = pixel(p)
  const x = Math.floor(px - 0.5)
  const y = Math.floor(py - 0.5)
  const [fx, fy] = [px - 0.5 - x, py - 0.5 - y]
  return (
    (cell(x, y) * (1 - fx) + cell(x + 1, y) * fx) * (1 - fy) +
    (cell(x, y + 1) * (1 - fx) + cell(x + 1, y + 1) * fx) * fy
  )
}

const nodeHeights = new Map()
for (const edge of edges) {
  // Water is flat, and as high as its lower shore: a lake ferry is not at sea level.
  const shore = Math.max(0, Math.min(height(edge.dense[0]), height(edge.dense.at(-1))))
  const raw = edge.dense.map((p) => (edge.roadClass === FERRY ? shore : Math.max(0, height(p))))
  const step = edge.lengthMetres / (raw.length - 1)
  const reach = Math.ceil((SMOOTH * 2.5) / step)
  edge.heights = raw.map((_, i) => {
    let sum = 0
    let weight = 0
    for (let j = Math.max(0, i - reach); j <= Math.min(raw.length - 1, i + reach); j++) {
      const w = Math.exp(-(((j - i) * step) ** 2) / (2 * SMOOTH ** 2))
      sum += raw[j] * w
      weight += w
    }
    return sum / weight
  })
  for (const [node, value] of [
    [edge.from, edge.heights[0]],
    [edge.to, edge.heights.at(-1)],
  ]) {
    const at = nodeHeights.get(node) ?? { sum: 0, weight: 0 }
    // A long road knows its height better than a slip lane a few pixels long.
    const weight = Math.min(edge.lengthMetres, 1000)
    at.sum += value * weight
    at.weight += weight
    nodeHeights.set(node, at)
  }
}
// Roads meeting at a junction meet at one height: each bends to it over its last kilometre.
for (const edge of edges) {
  const last = edge.heights.length - 1
  const step = edge.lengthMetres / last
  const lift = [edge.from, edge.to].map((node, side) => {
    const at = nodeHeights.get(node)
    return at.sum / at.weight - edge.heights[side ? last : 0]
  })
  const reach = Math.min(1000, edge.lengthMetres)
  edge.heights = edge.heights.map(
    (h, i) =>
      h + lift[0] * Math.max(0, 1 - (i * step) / reach) + lift[1] * Math.max(0, 1 - ((last - i) * step) / reach),
  )
}

// --- Thinned lines --------------------------------------------------------------------------------------
function thin(points) {
  const squeeze = Math.cos((points[0][1] * Math.PI) / 180) * 111195
  const flat = points.map(([x, y]) => [x * squeeze, y * 111195])
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()
    const [dx, dy] = [flat[b][0] - flat[a][0], flat[b][1] - flat[a][1]]
    const square = dx * dx + dy * dy
    let worst = TOLERANCE
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const [px, py] = [flat[i][0] - flat[a][0], flat[i][1] - flat[a][1]]
      const t = square ? Math.max(0, Math.min(1, (px * dx + py * dy) / square)) : 0
      const off = Math.hypot(px - dx * t, py - dy * t)
      if (off > worst) {
        worst = off
        at = i
      }
    }
    if (at > 0) {
      keep[at] = 1
      stack.push([a, at], [at, b])
    }
  }
  return keep
}
for (const edge of edges) {
  const keep = thin(edge.points)
  const last = edge.dense.length - 1
  const heightAt = (along) => {
    const at = Math.min(last, (along / edge.lengthMetres) * last)
    const i = Math.min(last - 1, Math.floor(at))
    return edge.heights[i] + (edge.heights[i + 1] - edge.heights[i]) * (at - i)
  }
  const points = [edge.points[0]]
  const elevations = [heightAt(0)]
  let along = 0
  let from = 0
  for (let i = 1; i < edge.points.length; i++) {
    along += metresBetween(edge.points[i - 1], edge.points[i])
    if (!keep[i]) continue
    // A long straight still climbs and falls: a ferry's does not.
    const pieces = edge.roadClass === FERRY ? 1 : Math.ceil((along - from) / LONGEST)
    for (let n = 1; n < pieces; n++) {
      const here = from + ((along - from) * n) / pieces
      points.push(edge.dense[Math.round((here / edge.lengthMetres) * last)])
      elevations.push(heightAt(here))
    }
    points.push(edge.points[i])
    elevations.push(heightAt(along))
    from = along
  }
  edge.points = points
  edge.elevations = elevations
}

// --- The file ------------------------------------------------------------------------------------------
// Numbered along the map, so neighbours have near numbers and the file packs small.
const cellOf = (p) =>
  `${Math.floor(p[1] * 4 + 1000)
    .toString()
    .padStart(5, '0')},${Math.floor((p[0] + 180) * 4)
    .toString()
    .padStart(5, '0')}`
const usedNodes = [...new Set(edges.flatMap((edge) => [edge.from, edge.to]))]
  .map((node) => ({ node, cell: cellOf(nodeAt[node]) }))
  .sort((a, b) => (a.cell < b.cell ? -1 : a.cell > b.cell ? 1 : a.node - b.node))
  .map(({ node }) => node)
const renumber = new Map(usedNodes.map((node, i) => [node, i]))
const usedNames = [0, ...new Set(edges.map((edge) => edge.name).filter(Boolean))]
const newName = new Map(usedNames.map((name, i) => [name, i]))
const bytes = encodeRoadNetwork({
  nodes: usedNodes.flatMap((node) => nodeAt[node]),
  edges: edges
    .map((edge) => ({
      ...edge,
      from: renumber.get(edge.from),
      to: renumber.get(edge.to),
      name: newName.get(edge.name),
    }))
    .sort((a, b) => a.from - b.from || a.to - b.to),
  classes: CLASSES,
  names: usedNames.map((name) => names[name]),
  meta: { region: 'British Columbia', source: basename(values.roads), flags: { unpaved: UNPAVED } },
})
const packed = gzipSync(bytes, { level: 9 })
await mkdir(OUT, { recursive: true })
await writeFile(join(OUT, 'roads-bc.bin.gz'), packed)
// The cameras' entry is written by build-cameras.mjs.
const kept = JSON.parse(await readFile(join(OUT, 'sources.json'), 'utf8').catch(() => '{}'))
await writeFile(
  join(OUT, 'sources.json'),
  JSON.stringify(
    {
      ...kept,
      roads: {
        source: 'National Road Network, British Columbia, edition 14 (GeoBase, Statistics Canada, 2018)',
        url: 'https://open.canada.ca/data/en/dataset/3d282116-e556-400c-9306-ca1a3cada77f',
        license: 'Open Government Licence - Canada',
        note: `Freeways, highways, arterials, collectors, ramps and ferries only, thinned to ${TOLERANCE} m. This edition states no one-way streets or speed limits. ${joined.count} straight links under ${GAP} m stand in for local streets, mostly at ferry ramps.`,
      },
      elevations: {
        source: 'Terrain Tiles (Mapzen terrarium), zoom 11',
        url: 'https://registry.opendata.aws/terrain-tiles/',
        note: 'Averaged along about 400 m of road. Bridges, tunnels and deep cuts read as the ground around them.',
      },
    },
    null,
    2,
  ) + '\n',
)
const pointCount = edges.reduce((sum, edge) => sum + edge.points.length, 0)
console.log(`${usedNodes.length} nodes, ${edges.length} edges, ${pointCount} points, ${usedNames.length} names`)
console.log(`${(bytes.length / 1e6).toFixed(1)} MB, ${(packed.length / 1e6).toFixed(2)} MB compressed`)
