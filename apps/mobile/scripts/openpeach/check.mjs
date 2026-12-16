// Optional OpenPeach integration test. See README.md for the pinned simulator
// and the boundary between MapLibre's React components and native rendering.
import { file } from 'bun'
import { argv, env } from 'node:process'
import { log, table as printTable, error } from 'node:console'
import assert from 'node:assert/strict'
import { resolve, join } from 'node:path'
const pg = resolve(import.meta.dir, '../../../..')
if (!env.OP) throw Error('Set OP to the Indosaram/openpeach checkout as described in README.md')
const op = resolve(env.OP)
const dir = import.meta.dir
const app = join(pg, 'apps/mobile')
const react = await import(join(op, 'node_modules/react/index.js'))
globalThis.openPeachRN = await import(join(op, 'packages/react-native/src/index.ts'))
const { renderRoot } = await import(join(op, 'packages/react-native/src/reconciler.ts'))
const { DEVICE_PRESETS } = await import(join(op, 'packages/core/src/device-presets.ts'))
const device = DEVICE_PRESETS['iphone-17-pro']
const { bundleResolvedReactNativeProject, resolveReactNativeProject } = await import(
  join(op, 'packages/react-native/src/project-resolver.ts')
)
const project = resolveReactNativeProject(app, { platform: 'ios', includeDataUris: true })
const shared = Object.fromEntries(
  (await file(join(app, 'shared-paths.json')).json()).modules
    .filter((m) => m.only !== 'types')
    .map((m) => [m.id, join(pg, m.file)]),
)
globalThis.__DEV__ = false
if (argv.includes('--diagnose')) {
  const { diagnose } = await import('./diagnose.mjs')
  await diagnose({ op, app, project, shared, bundleResolvedReactNativeProject })
}
const aliases = {
  ...shared,
  'react-native': join(dir, 'native-probe.mjs'),
  '@react-native/normalize-colors': join(app, 'node_modules/@react-native/normalize-colors/index.js'),
}
const probe = (globalThis.probe = new Map())
const bundle = await bundleResolvedReactNativeProject(
  { ...project, entryPath: join(dir, 'entry.jsx') },
  { platform: 'ios', aliases },
)
assert.deepEqual(bundle.diagnostics, [])
const field = await bundle.loadModule()
assert.equal(field.os, device.os)
const dataRoot = join(pg, 'vendor/bcdatamapper/datascrapers')
const feed = (f) => file(join(dataRoot, f)).json()
const routes = await feed('transit/output/prince_george_gtfs_routes.geojson')
const assignments = await feed('transit/source/bc_transit_pg_stops.geojson')
const city = await feed('citypg/output/transit_bus_stops.geojson')
const summary = await feed('transit/output/prince_george_gtfs_summary.json')
const places = await field.transit({
  geo: async () => routes.features,
  json: async (path) =>
    path === field.TRANSIT_ASSIGNMENTS_PATH ? assignments : path.endsWith('summary.json') ? summary : city,
})
const link = field.readPhoneLink('pgmaps-field://map/transit?lng=-122.74965&lat=53.91288&z=12.55')
log(device.shortLabel, field.os, places.length, 'rows', link)
assert.equal(link.id, 'transit')
assert.equal(link.camera.z, 12.55)
const camera = field.transitCamera(link.camera.z)
let hits = []
const choose = (h) => {
  hits = h
}
const workspace = field.fixture(places, places, choose)
const element = (props) => react.createElement(field.default, { workspace, camera, ...props })
const root = renderRoot(element({}), {
  onUncaughtError: error,
  onCaughtError: error,
  onRecoverableError: error,
})
log('Mounted', root.getSceneTree()?.testID, [...probe.keys()])
assert.ok(root.getSceneTree())
const spec = await import('@maplibre/maplibre-gl-style-spec')
const data = (id) => JSON.parse(probe.get(id).data)
const features = () => data('transit-network').features
const expected = new Set(field.GUIDE.map((r) => r.id))
const lanes = () => features().filter((f) => f.properties.route)
const hubs = () => features().filter((f) => f.properties.hub)
// Unwrap the values produced by MapLibre React Native's style converter.
const fromBridge = (x) => (x.type === 'array' ? x.value.map(fromBridge) : x.value)
const style = (id, key) => fromBridge(probe.get(id).reactStyle[key].stylevalue)
const assertWidth = (z, band) => {
  const expr = spec.createExpression(style('transit-lanes', 'lineWidth'), 'layers[5].paint.line-width')
  assert.equal(expr.result, 'success')
  const width = expr.value.evaluate({ zoom: z })
  const base = expr.value.evaluate({ zoom: band }) - 0.5
  assert.ok(Math.abs(width - (base * 2 ** (z - band) + 0.5)) < 1e-6)
  return width
}
const stops = data('map-point-results').features
const streetLayer = probe.get('map-points-results')
const dotLayer = probe.get('transit-stops')
const stopFilter = spec.featureFilter(dotLayer.filter, 'layers[6].filter').filter
const stopsAt = (z) => {
  if (z >= streetLayer.minzoom) return stops
  if (z < dotLayer.minzoom || z >= dotLayer.maxzoom) return []
  return features().filter((f) => stopFilter({ zoom: z }, { type: f.geometry.type, properties: f.properties }))
}
const selectedAt = (route) =>
  spec
    .createExpression(style('transit-lanes', 'lineOpacity'), 'layers[5].paint.line-opacity')
    .value.evaluate({ zoom: 12.55 }, { type: 'LineString', properties: { route } })
assert.equal(dotLayer.minzoom, 13)
assert.equal(dotLayer.maxzoom, 15)
assert.equal(streetLayer.minzoom, 15)
assert.equal(probe.get('transit-network').tolerance, 0)
assert.equal(probe.get('map-point-results').cluster, false)
assert.equal(style('transit-lanes', 'lineJoin'), 'round')
assert.equal(style('transit-lanes', 'lineCap'), 'round')
assert.equal(style('transit-numbers', 'symbolPlacement'), 'line')
assert.deepEqual(style('transit-numbers', 'textFont'), ['Noto Sans Bold'])
assert.deepEqual(
  features()
    .filter((f) => f.properties.letter)
    .map((f) => f.properties.letter)
    .sort(),
  ['A', 'C', 'H', 'J', 'N', 'O', 'V'],
)
const idOrder = [...probe.keys()]
for (const id of [
  'transit-lanes',
  'transit-outline',
  'transit-stops',
  'transit-transfer',
  'transit-letters',
  'transit-numbers',
]) {
  assert.equal(probe.get(id).source, 'transit-network')
  assert.equal(
    probe.get(id).beforeId,
    ['transit-lanes', 'transit-outline'].includes(id) ? 'pg-above-shapes' : 'pg-above-points',
  )
}
assert.ok(idOrder.indexOf('transit-outline') < idOrder.indexOf('transit-lanes'))
assert.ok(idOrder.indexOf('transit-lanes') < idOrder.indexOf('transit-transfer'))
const initial = probe.get('transit-network')
assert.equal(initial.hasOnPress, true)
const tap = (features) => {
  hits = []
  probe.get('transit-network').onPress({ nativeEvent: { features } })
  return field.hitPlaces(places, hits)
}
const route55 = lanes().find((f) => f.properties.route === '55')
const downtown = hubs().find((f) => f.properties.letter === 'A')
log('Downtown', downtown.geometry.coordinates)
const bays = tap([route55, downtown])
assert.equal(bays.length, 3)
assert.ok(bays.every((b) => b.facts.exchange === 'Downtown'))
assert.ok(bays.some((b) => b.facts.stop === '105002'))
for (const id of expected) {
  const rows = tap([lanes().find((f) => f.properties.route === id)])
  assert.ok(rows.length > 0)
  assert.ok(rows.every((row) => row.facts.routeShortName === id))
}
for (const hub of hubs()) {
  const rows = tap([hub])
  assert.ok(rows.length > 0)
  assert.ok(rows.every((row) => row.facts.exchange === hub.properties.hub))
}
log('PASS · Deep link parsing, layer order and simulated press events for all routes and hubs')
const update = (z) => root.flushSync(() => camera.update(z))
update(12.74)
assert.equal(probe.get('transit-network'), initial)
const frames = new Map()
const table = []
for (const z of [
  9.99, 10, 10.5, 11, 11.75, 12, 12.55, 12.75, 12.99, 13, 13.25, 13.5, 13.75, 13.99, 14, 14.25, 14.5, 14.75, 14.99, 15,
  15.25, 16, 17, 12.55,
]) {
  const old = probe.get('transit-network')
  const prev = camera.snapshot()
  update(z)
  const band = camera.snapshot()
  assert.equal(band, Math.floor(z * 4) / 4)
  assert.equal(old === probe.get('transit-network'), prev === band)
  assert.deepEqual(new Set(lanes().map((f) => f.properties.route)), expected)
  for (const f of lanes()) {
    const coords = f.geometry.coordinates
    assert.ok(coords.length >= 2)
    assert.ok(
      coords.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) < 86),
    )
  }
  assert.equal(hubs().length, z >= 10 && z < 15 ? 7 : 0)
  const visible = stopsAt(z)
  if (z < 13) assert.equal(visible.length, 0)
  else if (z < 15) {
    assert.ok(visible.length > 0 && visible.length < stops.length)
    for (const f of visible) {
      const place = places[f.properties.row]
      assert.equal(f.properties.stop, place.facts.stop)
      assert.ok(!place.facts.exchange)
      assert.deepEqual(f.geometry, place.geometry)
    }
    const dot = visible[0]
    assert.deepEqual(tap([lanes()[0], dot]), [places[dot.properties.row]])
  } else assert.equal(visible.length, stops.length)
  const width = assertWidth(z, band)
  table.push({
    zoom: z,
    band,
    segments: lanes().length,
    hubs: hubs().length,
    stopPoints: visible.length,
    width: +width.toFixed(3),
  })
  if ([10.5, 11, 12, 12.55, 13, 13.75, 14, 14.5, 15, 16].includes(z))
    frames.set(z, {
      z,
      lines: lanes(),
      hubs: hubs(),
      stops: visible,
      width,
      stopRadius: style(z < 15 ? 'transit-stops' : 'map-points-results', 'circleRadius'),
    })
}
printTable(table)
assert.equal(probe.get('transit-network').data, initial.data)
assert.ok(frames.get(14).lines.length > frames.get(13.75).lines.length)
assert.ok(frames.get(15).stops.some((s) => places[s.properties.row].facts.exchange))
const containsStop = (z, id) => frames.get(z).stops.some((f) => places[f.properties.row].facts.stop === id)
assert.ok(!containsStop(13.75, '105161'))
assert.ok(containsStop(14, '105161'))
assert.ok(containsStop(15, '105002'))
log('PASS · Zoom changes, round trip, stop and bay thresholds, line widths and coordinates')
const mount = (opts) => root.render(element(opts))
const highlight = places.find((p) => p.facts.route === '55-PRG')
mount({ workspace: { ...workspace, highlight } })
assert.equal(selectedAt('55'), 1)
assert.equal(selectedAt('5'), 0.25)
mount({ drawing: true, labels: false })
assert.equal(probe.get('transit-network').hasOnPress, false)
assert.equal(style('transit-letters', 'visibility'), 'none')
assert.equal(style('transit-numbers', 'visibility'), 'none')
assert.equal(style('transit-lanes', 'visibility'), 'visible')
mount({ workspace: { ...workspace, inField: true } })
assert.equal(probe.get('transit-network').hasOnPress, false)
for (const layer of [
  'transit-lanes',
  'transit-stops',
  'transit-transfer',
  'transit-letters',
  'transit-numbers',
  'transit-outline',
  'map-points-results',
])
  assert.equal(style(layer, 'visibility'), 'none')
mount({ offline: true, workspace: field.fixture(JSON.parse(JSON.stringify(places)), places, choose) })
assert.equal(probe.get('transit-network').data, initial.data)
assert.equal(probe.get('transit-network').hasOnPress, true)
assert.equal(style('transit-numbers', 'visibility'), 'visible')
const subset = places.filter((p) => p.facts.route === '55-PRG')
mount({ workspace: field.fixture(subset, places, choose) })
assert.ok(features().length > 0)
assert.ok(features().every((f) => f.properties.route === '55'))
tap([features()[0]])
assert.deepEqual(field.hitPlaces(subset, hits), subset)
mount({})
assert.equal(probe.get('transit-network').data, initial.data)
assert.equal(root.container.errors.length, 0)
root.unmount()
const last = probe.get('transit-network')
update(15.5)
assert.equal(probe.get('transit-network'), last)
log('PASS · Route 55 selection and filtering, visibility, drawing mode, JSON reload and unmount')
if (argv.includes('--render')) {
  const { render } = await import('./render.mjs')
  await render({
    op,
    device,
    react,
    frames,
    center: downtown.geometry.coordinates,
    places,
    stops,
    output: join(app, 'dist/openpeach'),
  })
}
