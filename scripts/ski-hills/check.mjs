// npm run ski:check [-- --export apps/mobile/dist] [-- --strict]
// Compare client data, routing and the ride for every registered hill, with the files Field loads from the site.
// With an export, make sure that no hill is packed into the app: a phone downloads the ones it opens.
// Reviewed missing connections are reported. Any change to those sets fails.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { parseArgs } from 'node:util'
import { hillSources } from './build-field-files.mjs'

const { values: flags } = parseArgs({ options: { export: { type: 'string' }, strict: { type: 'boolean' } } })
const registry = JSON.parse(readFileSync('scripts/ski-hills/hills.json', 'utf8'))
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const pin = json('apps/mobile/src/ski/packages.json')
const game = 'vendor/hart-ski-hill'
const data = 'src/pages/dev-ski-hills/data'
const hashes = {}
if (flags.export) {
  const { fileMetadata } = json(join(flags.export, 'metadata.json'))
  for (const platform of ['ios', 'android']) {
    assert(fileMetadata[platform], 'Export lacks ' + platform)
    hashes[platform] = new Set(fileMetadata[platform].assets.map((a) => sha(readFileSync(join(flags.export, a.path)))))
  }
}

// Use the production TypeScript readers, including the web URL and Field raw imports.
const server = await createServer({
  configFile: false,
  // The clean web checkout has no Expo install. Transform both portable
  // planners with these aliases without loading Field's Expo tsconfig.
  oxc: { tsconfig: false },
  logLevel: 'error',
  appType: 'custom',
  publicDir: false,
  resolve: {
    alias: {
      '@hart-ski-hill/loader': resolve(game, 'src/hill/loadHill.ts'),
      '@hart-ski-hill': resolve(game, 'src/index.ts'),
      '@': resolve('src'),
    },
  },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
const load = (file) => server.ssrLoadModule('/' + file)
const web = (file) => load('src/pages/dev-ski-hills/' + file + '.ts')
const results = []

/** The summer files belong together: every trail and lift is on the painted map, and the lifts said to run are the hill's. */
function checkSummer({ id, summer, summerUrl, summerTrailMapUrl }, map) {
  const { trails, liftTops, osmDate } = json(summerUrl.slice(1))
  const painted = json(summerTrailMapUrl.slice(1))
  const [whole] = painted.pictures
  const ids = (of) => of.map((one) => one.id).sort()
  const again = id + ' summer: run build_summer.py, then build_trail_map.py --summer'
  assert.equal(painted.osmDate, osmDate, again)
  assert.deepEqual(Object.keys(whole.runs).sort(), ids(trails), again)
  assert.deepEqual(Object.keys(whole.lifts).sort(), ids(map.lifts), again)
  assert.deepEqual(Object.keys(liftTops).sort(), ids(map.lifts), again)
  for (const trail of trails) assert.equal(whole.runs[trail.id].parts.length, trail.parts.length, again)
  for (const { images } of painted.pictures)
    for (const image of Object.values(images)) assert(readFileSync(data + '/' + image).length > 0)
  for (const lift of summer?.lifts ?? []) assert(ids(map.lifts).includes(lift), id + ' has no summer lift ' + lift)
}
try {
  const { HILLS, hillById } = await web('hills')
  const { skiDestinations } = await web('skiDestinations')
  const { hillItems, boundarySigns } = await web('skiHill')
  const { joinWinterHill, rideStart } = await web('joinWinterHill')
  const { readForest } = await web('forest')
  assert.equal(hillById('unknown/resort'), undefined)
  const { trails } = await load('apps/mobile/src/ski/trails.ts')
  const { plannerHill } = await load('apps/mobile/src/ski/planner.ts')
  const { loadPackage } = await load(game + '/src/hill/package.fixture.ts')
  assert.deepEqual(
    HILLS.map((h) => h.id),
    Object.keys(skiDestinations),
    'Web and Field hill list or order',
  )
  assert.deepEqual(HILLS.map((h) => h.ride.package).sort(), Object.keys(pin.packages).sort(), 'Field package list')
  assert.deepEqual(
    Object.keys(pin.packages).sort(),
    readdirSync(game + '/public/hills', { withFileTypes: true })
      .filter((f) => f.isDirectory())
      .map((f) => f.name)
      .sort(),
    'Ride folders',
  )
  for (const entry of HILLS) {
    const { id, name, ride } = entry
    const folder = join(game, 'public/hills', ride.package)
    const mapPath = data + '/' + id + '.json'
    const map = json(mapPath)
    const sources = hillSources(id, ride.package, pin)
    const field = trails(id, {
      data: JSON.parse(sources['map.json']),
      report: sources['report.json'] ? JSON.parse(sources['report.json']) : null,
    })
    const hill = loadPackage(ride.package)
    assert(
      map.runs.some((r) => r.id === registry[id].sampleRun && r.name),
      'Missing Field test run for ' + id,
    )
    assert(map.osmDate && map.licence && map.boundary.length >= 3, 'Missing source or extent for ' + id)
    if (field.report) assert(field.report.reported, 'Undated report for ' + id)
    assert.equal(hillById(id)?.id, id)
    assert.equal(entry.url, '/' + mapPath)
    assert.equal(map.id, id)
    assert.deepEqual(field.data, map)
    assert.deepEqual(field.report, entry.reportUrl ? json(entry.reportUrl.slice(1)) : null)
    for (const key of Object.keys(field.destination))
      assert.deepEqual(entry[key], field.destination[key], id + ' ' + key)
    assert.equal(hill.meta.id, ride.package)
    assert.equal(hill.meta.forest.zone, ride.forest)
    assert.equal(Boolean(hill.meta.boundary.approximate), Boolean(map.approximateExtent))
    if (map.approximateExtent) assert.equal(boundarySigns(map).features.length, 0)
    assert.deepEqual(hill.meta.attribution, pin.credits[ride.package])
    const files = pin.packages[ride.package]
    assert.deepEqual(
      Object.keys(files).sort(),
      readdirSync(folder)
        .filter((n) => /\.(?:bin|json|geojson)$/.test(n))
        .sort(),
    )
    const expected = new Map()
    for (const [file, record] of Object.entries(files)) {
      const bytes = readFileSync(join(folder, file))
      assert.deepEqual({ bytes: bytes.length, sha256: sha(bytes) }, record, id + ' ' + file)
      expected.set(file, record.sha256)
    }
    assert.equal(entry.coverUrl, '/' + data + '/' + id + '-cover.webp')
    assert.equal(entry.treesUrl, '/' + data + '/' + id + '-trees.bin')
    assert(readFileSync(entry.coverUrl.slice(1)).length > 0)
    assert.equal(entry.trailMapUrl, '/' + data + '/' + id + '-trail-map.json')
    const trailMap = json(entry.trailMapUrl.slice(1))
    assert.equal(trailMap.osmDate, map.osmDate, id + ' trail map is older than its runs: run build_trail_map.py')
    for (const { images } of trailMap.pictures)
      for (const image of Object.values(images)) assert(readFileSync(data + '/' + image).length > 0)
    checkSummer(entry, map)
    const buffer = readFileSync(entry.treesUrl.slice(1))
    const forest = readForest(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength))
    expected.set('map trees', sha(buffer))
    for (const suffix of ['', '-night']) {
      const file = 'cover-' + id + suffix + '.webp'
      expected.set(file, sha(readFileSync('apps/mobile/assets/ski/' + file)))
    }
    assert(existsSync(data + '/' + id + '-land.bin'), 'Missing land round ' + id)
    const offered = new Set(Object.values(sources).map(sha))
    for (const [file, digest] of expected) assert(offered.has(digest), 'Field cannot load ' + id + ' ' + file)
    for (const [os, set] of Object.entries(hashes))
      for (const [file, digest] of expected) assert(!set.has(digest), os + ' packs ' + id + ' ' + file)

    const items = hillItems(map, name)
    assert.deepEqual(items, field.items)
    assert.equal(new Set(items.map((i) => i.id)).size, items.length)
    const w = joinWinterHill(hill, items)
    const native = await plannerHill(field.items, async (file) => new Uint8Array(sources[file]))
    assert.deepEqual(native.places, w.places, id + ' planner choices')
    const byWays = map.runs.flatMap((r) => r.parts)
    assert.deepEqual(byWays.map((p) => p.way).sort(), hill.runs.map((r) => r.osmWayId).sort())
    assert.deepEqual(map.lifts.map((l) => l.way).sort(), hill.lifts.map((l) => l.osmWayId).sort())
    assert.deepEqual(map.areas.map((a) => a.id).sort(), hill.areas.map((a) => a.id).sort())
    for (const p of byWays) assert.equal(hill.runs.find((r) => r.osmWayId === p.way).difficulty, p.rating ?? 'unknown')
    const at = (id) => w.places.find((p) => p.id === id).point
    const base = at('hill:base'),
      summit = at('hill:summit')
    const plan = (a, b) => {
      const r = w.plan(a, b)
      assert.deepEqual(r, native.plan(a, b), id + ' web and Field routes differ')
      return (
        r && {
          metres: Math.round(r.lengthM),
          lifts: r.steps.filter((s) => s.kind === 'lift').map((s) => s.name),
          accessMetres: r.steps.filter((s) => s.kind === 'access').map((s) => Math.round(s.lengthM)),
        }
      )
    }
    assert.equal(w.places.filter((p) => p.group === 'Runs').length, 2 * map.runs.length, id + ' run choices')
    assert.equal(new Set(w.places.map((p) => p.id)).size, w.places.length)
    assert.deepEqual(
      w.places.map((p) => p.label),
      [...new Set(w.places.map((p) => p.label))],
      id + ' duplicate labels',
    )
    assert(plan(base, summit)?.lifts.length, id + ' missing lift ascent')
    assert(plan(summit, base)?.metres, id + ' missing default return')
    const lowerEntries = []
    const issues = {
      fromBase: [],
      fromStartToBase: [],
      fromSegmentEndToBase: [],
      liftTopToBase: [],
    }
    for (const item of items) {
      if (item.type !== 'run' && item.type !== 'lift') continue
      const ids = w.drawn(item.id)
      assert.equal(ids.length, item.type === 'run' ? item.run.parts.length : 1, item.title)
      for (const key of ids) assert.equal(w.itemOf(key), item.id)
      if (item.type === 'run') {
        const start = rideStart(w, item.id)
        assert(ids.includes(start.runId), item.title)
        assert.deepEqual(start, rideStart(native, item.id), item.title)
        const way = hill.runs.find((r) => r.id === start.runId).osmWayId
        assert.deepEqual(at('run:' + start.runId + ':top'), start.start, id + ' planner and ride top for ' + item.title)
        if (!plan(base, start.start)) {
          issues.fromBase.push({ name: item.title, way })
          const entry = w.reachableEntry(base, start.runId)
          assert.deepEqual(entry, native.reachableEntry(base, start.runId))
          if (entry) {
            assert(plan(base, entry), id + ' lower entry for ' + item.title)
            lowerEntries.push(item.title)
          }
        }
        if (!plan(start.start, base)) issues.fromStartToBase.push({ name: item.title, way })
      }
    }
    for (const r of hill.runs)
      if (!plan(r.local.at(-1), base)) issues.fromSegmentEndToBase.push({ name: r.displayName, way: r.osmWayId })
    for (const l of hill.lifts)
      if (!plan(l.local.at(-1), base)) issues.liftTopToBase.push({ name: l.displayName, way: l.osmWayId })
    const reviewed = registry[id].build.reviewedGaps ?? {}
    for (const [key, gaps] of Object.entries(issues)) {
      assert.deepEqual(
        gaps.map((g) => g.way).sort(),
        [...(reviewed[key] ?? [])].sort(),
        id +
          ' ' +
          key +
          ': access changed. Review these OSM ways before changing reviewedGaps: ' +
          JSON.stringify(gaps),
      )
    }
    results.push({
      id,
      name,
      osmDate: map.osmDate,
      report: field.report?.reported ?? null,
      runs: map.runs.length,
      segments: hill.runs.length,
      lifts: hill.lifts.length,
      areas: hill.areas.length,
      mapTrees: forest.count,
      rideTrees: hill.trees.length,
      files: Object.keys(files).length,
      fieldFiles: Object.keys(sources).length + 1,
      approximateExtent: Boolean(map.approximateExtent),
      down: plan(summit, base),
      up: plan(base, summit),
      issues,
      lowerEntries,
      hikes: hill.hikes?.length ?? 0,
    })
  }
  const review = results
    .filter((h) => !h.up || !h.down || Object.values(h.issues).some((xs) => xs.length))
    .map((h) => h.id)
  console.log(JSON.stringify({ revision: pin.revision, platforms: Object.keys(hashes), review, results }, null, 2))
  if (flags.strict && review.length) process.exitCode = 2
} finally {
  await server.close()
}
