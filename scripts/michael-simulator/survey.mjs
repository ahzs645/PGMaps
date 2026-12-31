// FOREST_RULES_DIR=/path/to/ForestRules node --import tsx scripts/michael-simulator/survey.mjs
// Offline inspection of the actual scene builder. See docs/michael-forest-survey.md.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import process from 'node:process'
import { URL, pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { Group, Raycaster, Vector3, Vector4 } from 'three'
import { decodeDryland, drylandKey } from '../../src/lib/trees/dryland.ts'
import { natural } from '../../src/pages/dev-michael-simulator/core/habitat.ts'
import { fromPackage } from '../../src/lib/engines/liveScene.ts'
import { stageFrame, stages } from '../../src/pages/dev-michael-simulator/core/route.ts'
import { center, forecourts, roadWidth } from '../../src/pages/dev-michael-simulator/core/trail.ts'
import { landscape } from '../../src/pages/dev-michael-simulator/scene/land.ts'
import { disposeScene } from '../../src/pages/dev-michael-simulator/scene/shapes.ts'

const revision = 'b19de935cdd2b0e3091117e7548c97945d046957'
const round = (n) => +n.toFixed(3)
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0)

export function forestRules(dir) {
  assert(dir, 'Set FOREST_RULES_DIR to a checkout of SamG-Coder/ForestRules at ' + revision)
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  assert.equal(git('rev-parse', 'HEAD'), revision, 'Check out ForestRules at ' + revision)
  assert.equal(git('status', '--porcelain', '--untracked-files=no'), '', 'Use an unmodified ForestRules checkout')
  return import(pathToFileURL(resolve(dir, 'tools/index.mjs')))
}

export function readBank() {
  const source = new URL('../../src/lib/trees/dryland.generated.json.gz', import.meta.url)
  const data = JSON.parse(gunzipSync(readFileSync(source)))
  return { bank: decodeDryland(data), treeGen: data.revision }
}

// Use the same sites in the comparison. The control labels all shapes of one
// species as one model. ForestRules counts projected pairs before occlusion.
export function projectedRepeats({ land, size }, trees, scoreViews) {
  const tiles = []
  for (let s = 0; s < size; s += 10) tiles.push({ id: String(s), cx: center(land, s), cz: -s })
  const directions = { north: 0, east: 90, south: 180, west: 270 }
  function station(id, direction) {
    const s = Number(id)
    const turn = Math.atan((center(land, s + 1) - center(land, s - 1)) / 2)
    return { x: center(land, s), z: -s, yaw: (turn * 180) / Math.PI + directions[direction] }
  }
  // At the edges of a 16:9 view with the default 48° lens the farthest
  // projected point is 16.6 m away, inside the shrub detail range.
  const survey = { tiles, trees, station, range: [1, 13], slope: Math.tan((24 * Math.PI) / 180) * (16 / 9) }
  const rows = scoreViews(survey)
  const comparison = Array.from(
    Map.groupBy(trees, (tree) => tree.species),
    ([species, group]) => {
      const sample = { ...survey, trees: group }
      return {
        species,
        projectedPairs: sum(scoreViews(sample), 'pairs'),
        singleModelPairs: sum(scoreViews({ ...sample, modelKey: (tree) => tree.species }), 'pairs'),
      }
    },
  )
  const top = rows.sort((a, b) => b.repeat - a.repeat)[0]
  return {
    comparison,
    views: rows.length,
    projectedPairs: sum(rows, 'pairs'),
    singleModelPairs: sum(comparison, 'singleModelPairs'),
    peak: top.first && {
      view: top.camera,
      score: top.repeat,
      pair: top.first.map(({ species, x, z }) => ({ species, x, s: -z })),
    },
  }
}

// Raycast independently of the placement sampler. Limit each ray to one
// strip using the same index ranges the moving window draws.
export function inspectBases(stage, road, sites) {
  const { rows, step } = road.userData
  const paving = forecourts(stage)
  const ray = new Raycaster()
  ray.ray.direction.set(0, -1, 0)
  road.geometry.computeBoundingBox()
  const above = road.geometry.boundingBox.max.y + 1
  const { start, count } = road.geometry.drawRange
  let bases = 0,
    high = 0,
    buried = 0,
    paved = 0,
    inLane = 0,
    highest = null
  try {
    for (const { x, y, z, height, species } of sites) {
      const s = -z
      if (s < 0 || s > stage.size) continue
      bases++
      const i = rows.findIndex((row) => Math.fround(row) > s) - 1
      road.geometry.setDrawRange(i * step, step)
      ray.ray.origin.set(x, above, z)
      const [hit] = ray.intersectObject(road, false)
      assert(hit, `No terrain under ${species} on ${stage.land} at x=${x}, s=${s}`)
      const gap = y - hit.point.y
      if (gap > 0.05) {
        high++
        if (!highest || gap > highest.gap) highest = { species, x: round(x), s: round(s), gap }
      }
      if (gap + height < 0) buried++
      const side = x - center(stage.land, s)
      if (paving(s, side) > 0.9) paved++
      // Deliberate loose gravel in the tyre tracks still gets a contact check.
      if (Math.abs(side) < roadWidth(stage.land) - 0.45 && species !== 'pebbles' && species !== 'scree') inLane++
    }
  } finally {
    road.geometry.setDrawRange(start, count)
  }
  if (highest) highest.gap = round(highest.gap)
  return { bases, high, buried, paved, inLane, highest }
}

// Count each local plant once, before detail culling, then match it to
// exactly one placement handed to the live engine (a mesh or a shared tree).
function placements(root, stage, bank, live) {
  const sites = []
  const pending = new Set()
  const key = (x, y, z) => [x, y, z].map(Math.fround).join(',')
  // The far brush repeats nearby plants and adds clumps past the roadside.
  const meshes = root.children.filter((m) => m.isInstancedMesh && m.userData.minimum !== undefined && !m.userData.far)
  for (const { userData, geometry, instanceMatrix, name } of meshes) {
    if (userData.minimum !== 0) continue
    const species = userData.model ?? drylandKey(name.replace(/ detail$/, ''))
    const { kind } = bank[species]
    const model = createHash('sha256')
      .update(species)
      .update(geometry.attributes.position.array)
      .update(geometry.index.array)
      .digest('hex')
    geometry.computeBoundingBox()
    const size = geometry.boundingBox.getSize(new Vector3())
    const m = instanceMatrix.array
    for (let i = 0; i < m.length; i += 16) {
      const x = m[i + 12],
        y = m[i + 13],
        z = m[i + 14]
      const scale = m[i + 5],
        yaw = Math.atan2(m[i + 8], m[i])
      const height = size.y * scale,
        width = Math.max(size.x, size.z) * scale
      assert([x, y, z, yaw, width, height].every(Number.isFinite) && height > 0 && width > 0)
      sites.push({
        id: sites.length,
        x,
        y: y + geometry.boundingBox.min.y * scale,
        z,
        height,
        width,
        yaw,
        species,
        model,
        kind,
      })
      pending.add(key(x, y, z))
    }
  }
  assert(sites.length && pending.size === sites.length, 'Missing or duplicated scenery bases on ' + stage.land)
  for (const { userData } of meshes) {
    if (userData.webOnly) continue
    const m = userData.packaged
    for (let i = 0; i < m.length; i += 16)
      assert(pending.delete(key(m[i + 12], m[i + 13], m[i + 14])), 'Unexpected live mesh on ' + stage.land)
  }
  for (let i = 0; i < live.length; i++) {
    const { east, foot, north } = live.at(i)
    assert([east, foot, north].every(Number.isFinite), 'Incomplete live tree on ' + stage.land)
    assert(
      pending.delete(key(...fromPackage(stageFrame(stage), [east, north, foot]))),
      'Unexpected live tree on ' + stage.land,
    )
  }
  assert.equal(pending.size, 0, 'Scenery missing from live inputs on ' + stage.land)
  return sites
}

export function surveyStage(stage, bank, { measure, scoreViews }) {
  const root = new Group()
  try {
    const live = landscape(root, stage, null, { red: new Vector4(), ed: new Vector4() }, bank, natural)
    const road = root.children.find((m) => m.geometry?.attributes.terrain)
    const sites = placements(root, stage, bank, live)
    const trees = sites.filter(({ kind }) => kind === 'tree' || kind === 'shrub')
    const { attributes, index } = road.geometry
    const peak = (out) => (x, z, degrees) => {
      if (
        degrees <= out.degrees ||
        z > 0 ||
        -z > stage.size ||
        Math.abs(x - center(stage.land, -z)) > roadWidth(stage.land)
      )
        return
      Object.assign(out, { degrees, x: round(x), s: round(-z) })
    }
    const slope = { degrees: 0 },
      fold = { degrees: 0 }
    const { degenerate } = measure(attributes.position.array, index.array, peak(slope), peak(fold))
    assert.equal(degenerate, 0, 'Degenerate terrain faces on ' + stage.land)
    for (const result of [slope, fold]) result.degrees = round(result.degrees)
    return {
      chapter: stage.chapter,
      land: stage.land,
      slope,
      fold,
      matched: sites.length,
      liveTrees: live.length,
      ...inspectBases(stage, road, sites),
      ...projectedRepeats(stage, trees, scoreViews),
    }
  } finally {
    disposeScene(root)
  }
}

if (process.argv[1] === import.meta.filename) {
  const rules = await forestRules(process.env.FOREST_RULES_DIR)
  const { bank, treeGen } = readBank()
  const reports = [],
    comparisons = []
  for (const stage of stages) {
    if (!stage.size) continue
    const { comparison, ...report } = surveyStage(stage, bank, rules)
    comparisons.push(...comparison)
    reports.push(report)
  }
  const bySpecies = Array.from(
    Map.groupBy(comparisons, (row) => row.species),
    ([species, rows]) => ({
      species,
      projectedPairs: sum(rows, 'projectedPairs'),
      singleModelPairs: sum(rows, 'singleModelPairs'),
    }),
  ).sort((a, b) => b.projectedPairs - a.projectedPairs)
  const fields = [
    'matched',
    'liveTrees',
    'bases',
    'high',
    'buried',
    'paved',
    'inLane',
    'views',
    'projectedPairs',
    'singleModelPairs',
  ]
  const totals = Object.fromEntries(fields.map((field) => [field, sum(reports, field)]))
  process.stdout.write(JSON.stringify({ forestRules: revision, treeGen, totals, bySpecies, reports }, null, 2) + '\n')
}
