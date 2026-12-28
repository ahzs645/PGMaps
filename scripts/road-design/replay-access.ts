/** Run from the root with node --use-env-proxy --import tsx scripts/road-design/replay-access.ts */
import fs from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { decode } from 'fast-png'
import { parseCsvRecords } from '../../src/lib/parseCsv'
import { decodeTerrariumElevation } from '../../src/lib/forestry/terrain/terrain'
import { DEFAULT_ROAD_SETTINGS, loadRegionalTerrain, localMetricGrid } from '../../src/pages/dev-forestry-roads/terrain'
import { accessStarts } from '../../src/pages/dev-forestry-roads/accessReview'
import { accessReach } from '../../src/pages/dev-forestry-roads/accessReach'
import { nearestExistingRoadPoint } from '../../src/pages/dev-forestry-roads/fsrNetwork'
import { DEFAULT_ROUTE_OPTIONS, suggestRoutes, type RouteCandidate } from '../../src/pages/dev-forestry-roads/routing'
import { resolvedGroundWindow, groundTrendTerrain } from '../../src/pages/dev-forestry-roads/groundTrend'
import { distance } from '../../src/pages/dev-forestry-roads/engine'
import type { Coordinate, ContextFeature } from '../../src/pages/dev-forestry-roads/types'

// An independent bundle can supply fieldRejection and a surveyed reference in the same format.
const dir = (process.argv[2] ?? 'examples/forestry/access-history/reference-pairs') + '/'
const cache = 'tmp/regional/'
fs.mkdirSync(cache, { recursive: true })
const request = globalThis.fetch
globalThis.fetch = async (url, args) => {
  const name = cache + String(url).split('/').slice(-3).join('-')
  if (fs.existsSync(name)) return new Response(fs.readFileSync(name))
  const res = await request(url, args)
  if (res.ok) fs.writeFileSync(name, new Uint8Array(await res.clone().arrayBuffer()))
  return res
}
const collection = JSON.parse(
  gunzipSync(fs.readFileSync(dir + 'reference-pairs.geojson.gz')).toString(),
) as GeoJSON.FeatureCollection
const dates = parseCsvRecords(fs.readFileSync(dir + 'road-first-seen.csv', 'utf8'))
const byPair = Map.groupBy(collection.features, (f) => String(f.properties?.pair))
const setup = (id: string) => {
  const b = byPair.get(id)?.find((f) => f.properties?.role === 'block')?.properties
  if (!b?.licence || !b?.cutting_permit) return ''
  return b.licence + '|' + b.cutting_permit
}
const cutoff = '2023-01-01'
const plans = Map.groupBy(dates, (r) => setup(r.oid))
function overlap(a: Coordinate[], b: Coordinate[]) {
  const road: ContextFeature = {
    id: 'line',
    kind: 'existing-road',
    name: 'Line',
    geometry: { type: 'LineString', coordinates: b },
  }
  let length = 0,
    close = 0
  for (let i = 1; i < a.length; i++) {
    const v = a[i - 1],
      w = a[i],
      m = distance(v, w),
      steps = Math.max(1, Math.ceil(m / 5))
    for (let k = 0; k < steps; k++) {
      const t = (k + 0.5) / steps
      const near = nearestExistingRoadPoint([v[0] + t * (w[0] - v[0]), v[1] + t * (w[1] - v[1])], road)!
      if (near.distanceM <= 30) close += m / steps
    }
    length += m
  }
  return Math.round((100 * close) / length)
}
for (const d of dates) {
  if (!setup(d.oid) || d.final !== 'dated' || d.last_before < cutoff) continue
  const plan = plans.get(setup(d.oid))!
  if (plan.some((r) => r.final !== 'dated' || r.last_before < cutoff || r.district !== d.district)) continue
  // In each fold withhold the entire district. No road or parameters from
  // the earlier pool are used by this fixed-rule replay.
  const earlier = [...plans.entries()].filter(
    ([key, group]) =>
      key &&
      group.every((r) => r.final === 'dated' && r.first_after && r.first_after < cutoff && r.district !== d.district),
  )
  if (earlier.some(([key]) => key === setup(d.oid))) throw Error('Plan leakage')
  const features = byPair.get(d.oid)!
  const role = (s: string) => features.filter((f) => f.properties?.role === s)
  const block = role('block')[0].geometry,
    junction = role('junction')[0]?.geometry,
    road = role('built_road')[0].geometry
  if (
    role('built_road').length !== 1 ||
    road.type !== 'LineString' ||
    junction?.type !== 'Point' ||
    block.type !== 'Polygon'
  )
    continue
  const human = road.coordinates as Coordinate[],
    j = junction.coordinates as Coordinate
  if (distance(human[0], j) > distance(human.at(-1)!, j)) human.reverse()
  if (distance(human[0], j) > 30) continue
  const end = human.at(-1)!
  const existing: ContextFeature[] = role('existing_road').flatMap((f, i) =>
    f.properties?.status === 'ACTIVE' && f.geometry.type === 'LineString'
      ? [{ id: String(i), name: 'Host', kind: 'existing-road', geometry: f.geometry }]
      : [],
  )
  const starts = accessStarts({ kind: 'point', coordinate: end }, existing, { kind: 'mapped', count: 3 })
  const report = {
    pair: d.oid,
    setup: setup(d.oid),
    district: d.district,
    before: d.last_before,
    after: d.first_after,
    hosts: starts.length,
    otherDistrictEarlierPlans: earlier.length,
    fieldRejection: d.fieldRejection?.trim() || null,
  }
  try {
    const points = [...human, ...block.coordinates[0], ...starts.map((s) => s.target.coordinate)]
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1])
    const { metadata, source } = await loadRegionalTerrain(
      [Math.min(...xs) - 0.02, Math.min(...ys) - 0.014, Math.max(...xs) + 0.02, Math.max(...ys) + 0.014],
      undefined,
      async (bytes) => {
        const { width, height, channels, data } = decode(new Uint8Array(bytes))
        return Float32Array.from({ length: width * height }, (_, i) =>
          decodeTerrariumElevation(data[channels * i], data[channels * i + 1], data[channels * i + 2]),
        )
      },
    )
    const groundWindowM = resolvedGroundWindow(DEFAULT_ROUTE_OPTIONS, metadata.resolutionM)
    const errors: string[] = []
    const attempt = (coordinate: Coordinate, label: string) => {
      try {
        return suggestRoutes(coordinate, end, source, DEFAULT_ROAD_SETTINGS, existing, {
          ...DEFAULT_ROUTE_OPTIONS,
          groundWindowM,
          alternatives: 1,
        }).routes[0]
      } catch (e) {
        errors.push(label + ' — ' + String(e))
        return null
      }
    }
    const trials = starts.map(({ target }, i) => attempt(target.coordinate, 'Host ' + (i + 1)))
    const nearest = trials[0],
      best = trials.filter((x): x is RouteCandidate => !!x).sort((a, b) => a.searchScore - b.searchScore)[0]
    // Only this diagnostic sees the mapped start. It never competes in host selection.
    const fixed = attempt(human[0], 'Fixed endpoints')
    const compared = [...trials, fixed].filter((x): x is RouteCandidate => !!x)
    const reach = await accessReach({
      routes: [{ coordinates: human }, ...compared],
      block,
      context: existing,
      ground: groundTrendTerrain(source, groundWindowM),
      resolutionM: metadata.resolutionM,
      ...localMetricGrid(end),
    })
    const metrics = (r?: RouteCandidate | null) =>
      r
        ? {
            junctionM: Math.round(distance(r.coordinates[0], j)),
            predictedNearMapped: overlap(r.coordinates, human),
            mappedNearPredicted: overlap(human, r.coordinates),
            served: Math.round(100 * reach[1 + compared.indexOf(r)].coveredShare),
          }
        : null
    console.log(
      JSON.stringify({
        ...report,
        humanServed: Math.round(100 * reach[0].coveredShare),
        nearest: metrics(nearest),
        best: metrics(best),
        fixed: metrics(fixed),
        errors,
      }),
    )
  } catch (e) {
    console.log(JSON.stringify({ ...report, error: String(e) }))
  }
}
