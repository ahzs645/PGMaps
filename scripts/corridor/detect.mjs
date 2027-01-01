import console from 'node:console'
import process from 'node:process'
import { URL } from 'node:url'
import { readFileSync, writeFileSync } from 'node:fs'
import { detectSupports, fitWireBands, vegetationProfile } from '@pgmaps/geo-toolkit/calculations/power-scan'
import { distanceKm } from '@pgmaps/geo-toolkit/calculations/geo'
import { wireElevation } from '@pgmaps/geo-toolkit/calculations/power-lines'

const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const [older, newer, output, route] = process.argv.slice(2)
if (!output) throw Error('Usage: node detect.mjs older.json newer.json output.json [towers.geojson]')
const inputs = read(route ?? new URL('./towers.geojson', import.meta.url))
const nodes = inputs.features.map(({ properties, geometry }, i) => {
  if (
    properties.position !== i + 1 ||
    geometry.type !== 'Point' ||
    properties.power !== 'tower' ||
    !Number.isSafeInteger(properties.osm_id) ||
    geometry.coordinates.length !== 2 ||
    !geometry.coordinates.every(Number.isFinite)
  )
    throw Error('Expected contiguous, ordered tower points')
  return { id: properties.osm_id, point: geometry.coordinates }
})
if (new Set(nodes.map((n) => n.id)).size !== nodes.length) throw Error('Duplicate OSM support')
function scan(path) {
  const { file, surface, points, half } = read(path)
  const data = points.map(([x, y, z, ground, multi]) => ({ x, y, z, ground, multi }))
  const supports = detectSupports(data, { halfWidth: 16, minSpacing: 50, minHeight: 13, minReturns: 240 })
  const positions = supports.map((s) => {
    const i = Math.floor(s.x)
    const [lon, lat, z] = surface[i][1]
    if (z == null) throw Error('Missing ground under structure')
    const point = [lon, lat].map(
      (v, d) => v + (surface[i + 1][1][d] - v) * (s.x - i) + ((surface[i][2][d] - v) * s.y) / half,
    )
    return { point, top: s.top, ground: z }
  })
  const spans = supports.slice(1).map((end, i) => {
    const a = supports[i]
    const bands = fitWireBands(data, a, end, [-12, 0, 12], { radius: 1, minHeight: 9, endBuffer: 6 })
    if (bands.some((b) => b === null)) throw Error('Unresolved band at span ' + (i + 1))
    // Multiple echoes can come from vegetation or from wires. Exclude the
    // fitted bundles and tower ends. This remains a visual screening proxy.
    const candidates = []
    for (const p of data) {
      if (!p.multi || p.x <= a.x || p.x >= end.x) continue
      const t = (p.x - a.x) / (end.x - a.x)
      if (
        bands.some(
          (b) =>
            Math.abs(p.y - a.y - (end.y - a.y) * t - b.offset) < 1.2 &&
            Math.abs(p.z - wireElevation(b.start, b.end, b.sag, t)) < 1,
        )
      )
        continue
      candidates.push({ ...p, vegetation: true })
    }
    const gaps = vegetationProfile(candidates, a, end, bands, { bins: 48, endBuffer: 9, radius: 2 })
    const ground = Array.from({ length: 49 }, (_, j) => surface[Math.round(a.x + ((end.x - a.x) * j) / 48)][1][2])
    return { bands, ground, gaps }
  })
  console.log(
    file,
    positions.length,
    'supports',
    spans.map((s) => s.gaps.filter(Boolean).length),
    'candidate bins',
  )
  return { positions, spans, file }
}
const prev = scan(older),
  current = scan(newer)
if (
  prev.file === current.file ||
  prev.positions.length !== current.positions.length ||
  current.positions.length < 2 ||
  current.positions.length > nodes.length
)
  throw Error('Verify scan coverage and correspondence')
const separation = (a, b) => distanceKm(a, b) * 1000
const checks = current.positions.map((s, i) => {
  const earlier = prev.positions[i].point
  const offset = separation(s.point, nodes[i].point)
  const repeat = separation(s.point, earlier)
  if (!Number.isFinite(offset + repeat) || offset > 5 || repeat > 1) throw Error('Check match at ' + i)
  return { height: s.top - s.ground, ground: s.ground, offset, repeat }
})
console.table(checks)
const result = {
  source: inputs.source,
  attribution: inputs.attribution,
  scans: [prev.file, current.file],
  nodes,
  checks,
  spans: current.spans,
}
writeFileSync(output, JSON.stringify(result, (_, v) => (typeof v === 'number' ? Number(v.toFixed(7)) : v), 2) + '\n')
