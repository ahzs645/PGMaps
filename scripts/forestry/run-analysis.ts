/**
 * Runs `/dev/forestry/visual-quality`'s sightline analysis off the page, in Node: the same `runAnalysisJob` the
 * analysis worker runs, on the same AWS Terrarium tiles and the same live VRI read, printing the figures step 3's
 * Results panel shows (`runResultMetrics`, through `runFigures`'s readiness rule).
 *
 *   npm run visuals:run-analysis -- <file> [--json] [--archive=<out.zip>] [--cache=<dir>] [--no-cache]
 *
 * <file> is a Saved views file (`pgmaps-driving-preview`), a project (`.pgvq.zip` or its JSON), a bare scene, or a
 * sightline archive (`pgmaps-sightline-inputs-v1`, Save & export's *Sightline archive*), which is replayed from the
 * inputs it holds, with no network, and checked against the figures it recorded.
 *
 * --archive writes this run's own archive: the page replays it (Reference runs) and must reach the same figures, which
 * is how a run made here is checked against the browser. Terrain tiles are kept under --cache (default
 * tmp/run-analysis-cache) as the PNGs AWS served; the inventory is read live every time, as the page reads it.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { execSync } from 'node:child_process'
import { decode as decodePng } from 'fast-png'
import { unzipSync } from 'fflate'
import { runAnalysisJob } from '../../src/pages/dev-forestry/analysisJob.ts'
import { replayRun, retainRun, tileName } from '../../src/pages/dev-forestry/analysisReplay.ts'
import { parseVegetationStands, vegetationQueryUrl } from '../../src/pages/dev-forestry/bcVegetationInventory.ts'
import { canonicalInput } from '../../src/pages/dev-forestry/integrity.ts'
import { parsePreview } from '../../src/pages/dev-forestry/previewState.ts'
import { openProjectArchive } from '../../src/pages/dev-forestry/projectArchive.ts'
import { runFigures } from '../../src/pages/dev-forestry/runFigures.ts'
import { parseScene, type ForestryScene } from '../../src/pages/dev-forestry/scene.ts'
import { buildSceneInput, findSceneLandform } from '../../src/pages/dev-forestry/sceneInput.ts'
import type { AnalysisResult } from '../../src/pages/dev-forestry/types.ts'
import { runResultMetrics } from '../../src/pages/dev-forestry/viewpointSummaryRows.ts'
import {
  DEM_TILE_SIZE,
  ElevationGrid,
  TERRARIUM_TILE_URL,
  decodeTerrariumElevation,
  demTileCoordinates,
  demTileUrl,
  type DemTileRange,
} from '../../src/lib/forestry/terrain/terrain.ts'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(`--${name}`)
const option = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const file = args.find((a) => !a.startsWith('--'))
if (!file) {
  console.error(
    'Usage: run-analysis <saved views | project | scene | sightline archive> [--json] [--archive=<out.zip>]',
  )
  process.exit(2)
}
const cacheDir = flag('no-cache') ? null : (option('cache') ?? 'tmp/run-analysis-cache')
const log = (line: string) => {
  if (!flag('json')) console.log(line)
}
const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')

/** Tile and request attempts, as the toolkit's loader makes them (`loadElevationGrid`). */
const ATTEMPTS = 2
const TIMEOUT_MS = 30_000

async function fetchBytes(url: string, signal?: AbortSignal): Promise<Uint8Array> {
  let last: unknown = null
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    try {
      const timeout = AbortSignal.timeout(TIMEOUT_MS)
      const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
      return new Uint8Array(await response.arrayBuffer())
    } catch (error) {
      if (signal?.aborted) throw error
      last = error
    }
  }
  throw last instanceof Error ? last : new Error(String(last))
}

/** A Terrarium PNG to metres, as the browser's canvas decode reads it (`decodeTerrariumTile`). */
function decodeTerrarium(bytes: Uint8Array): Float32Array {
  const png = decodePng(bytes)
  if (png.width !== DEM_TILE_SIZE || png.height !== DEM_TILE_SIZE || png.depth !== 8)
    throw new Error('Unexpected terrain tile format')
  const out = new Float32Array(DEM_TILE_SIZE * DEM_TILE_SIZE)
  const data = png.data as Uint8Array
  const palette = png.palette
  for (let i = 0; i < out.length; i++) {
    const rgb = palette
      ? palette[data[i]]
      : [data[i * png.channels], data[i * png.channels + 1], data[i * png.channels + 2]]
    out[i] = decodeTerrariumElevation(rgb[0], rgb[1], rgb[2])
  }
  return out
}

const stats = { tiles: 0, cached: 0, missing: 0, vriBytes: 0, vriMs: 0, terrainMs: 0, vriUrl: '' }
/** Decoded tiles by archive name, for `--archive`. */
const retained = new Map<string, Uint8Array>()

async function loadTerrain(range: DemTileRange, onProgress: (done: number, total: number) => void) {
  const started = performance.now()
  const grid = new ElevationGrid(range)
  const tiles = demTileCoordinates(range)
  let next = 0,
    done = 0,
    missingTileCount = 0
  const lane = async () => {
    while (next < tiles.length) {
      const { x, y } = tiles[next++]
      const url = demTileUrl(x, y, range.zoom, TERRARIUM_TILE_URL)
      const path = cacheDir ? join(cacheDir, 'terrarium', String(range.zoom), String(x), `${y}.png`) : null
      try {
        let bytes: Uint8Array
        if (path && existsSync(path)) {
          bytes = new Uint8Array(readFileSync(path))
          stats.cached++
        } else {
          bytes = await fetchBytes(url)
          if (path) {
            mkdirSync(dirname(path), { recursive: true })
            writeFileSync(path, bytes)
          }
        }
        const cells = decodeTerrarium(bytes)
        retained.set(tileName(x, y), new Uint8Array(cells.buffer))
        grid.setTile(x, y, cells)
      } catch {
        // As in the page: a missing tile reads NaN, which no sightline treats as sea level.
        missingTileCount++
      }
      onProgress(++done, tiles.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, tiles.length) }, lane))
  stats.tiles = tiles.length
  stats.missing = missingTileCount
  stats.terrainMs = performance.now() - started
  return { grid, missingTileCount }
}

async function readVegetation(bounds: [number, number, number, number], signal: AbortSignal) {
  const started = performance.now()
  stats.vriUrl = vegetationQueryUrl(bounds)
  const bytes = await fetchBytes(stats.vriUrl, signal)
  stats.vriBytes = bytes.length
  stats.vriMs = performance.now() - started
  const payload = JSON.parse(new TextDecoder().decode(bytes)) as { exceptions?: unknown }
  if (payload?.exceptions) throw new Error('The BC vegetation inventory refused that query.')
  return parseVegetationStands(payload)
}

/** A digest of what the run decided, sample by sample: equal digests are the same run. */
function resultDigest(result: AnalysisResult) {
  const hash = createHash('sha256')
  for (const t of result.targets) {
    hash.update(t.targetId)
    for (const array of [t.positions, t.visibleByStation, t.visibleDistances, t.anyVisible])
      hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))
  }
  hash.update(JSON.stringify([result.perspectiveByStation, result.planimetricAlteration]))
  return hash.digest('hex')
}

function gitCommit() {
  try {
    return execSync('git rev-parse --short=12 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim()
  } catch {
    return null
  }
}

async function readScene(bytes: Uint8Array): Promise<ForestryScene | { archive: Blob }> {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = unzipSync(bytes, { filter: (e) => e.name === 'manifest.json' })
    const manifest = entries['manifest.json'] ? JSON.parse(new TextDecoder().decode(entries['manifest.json'])) : null
    if (manifest?.format === 'pgmaps-sightline-inputs-v1') return { archive: new Blob([bytes as BlobPart]) }
    return (await openProjectArchive(new Blob([bytes as BlobPart]))).state.scene
  }
  const raw = JSON.parse(new TextDecoder().decode(bytes)) as { type?: unknown; format?: unknown }
  if (raw?.type === 'pgmaps-driving-preview') {
    const preview = parsePreview(raw)
    if (!preview) throw new Error('The Saved views file could not be read.')
    return preview.scene
  }
  if (raw?.format === 'pgmaps-visual-quality-project')
    return (await openProjectArchive(new Blob([bytes as BlobPart]))).state.scene
  const scene = parseScene(raw)
  if (!scene) throw new Error('Not a Saved views file, a project, a scene or a sightline archive.')
  return scene
}

function figureLines(result: AnalysisResult, scene: ForestryScene | null) {
  const figures = runFigures(result)
  const rows = scene
    ? runResultMetrics({ result, block: null, landform: findSceneLandform(scene), thresholds: scene.thresholds })
    : []
  return { figures, rows }
}

const bytes = new Uint8Array(readFileSync(file))
const read = await readScene(bytes)
const started = performance.now()
if ('archive' in read) {
  const replay = await replayRun(read.archive)
  const { figures, rows } = figureLines(replay.result, null)
  const out = {
    mode: 'replay',
    file,
    inputSha256: sha256(bytes),
    resultSha256: resultDigest(replay.result),
    matchesRecorded: replay.replayMatches,
    maxDeltaPp: replay.replayMaxDeltaPp,
    mismatches: replay.replayMismatches,
    calcVersion: replay.replayCalcVersion,
    state: figures.state,
    perspective: figures.perspective ?? figures.diagnostic.perspective,
    planimetric: figures.planimetric ?? figures.diagnostic.planimetric,
    gaps: figures.gaps.map((g) => g.text),
    ms: Math.round(performance.now() - started),
    rows,
  }
  if (flag('json')) console.log(JSON.stringify(out, null, 2))
  else {
    log(`Replayed ${file}: ${replay.replayMatches ? 'matches' : 'DIFFERS FROM'} the figures it recorded`)
    for (const m of replay.replayMismatches ?? []) log(`  ${m}`)
    log(`  state ${figures.state}; result sha256 ${out.resultSha256.slice(0, 16)}; ${out.ms} ms`)
  }
  process.exit(replay.replayMatches ? 0 : 1)
}

const scene = read
const input = buildSceneInput(scene)
const { result, inputs } = await runAnalysisJob(input, { loadTerrain, readVegetation })
const ms = Math.round(performance.now() - started)
const { figures, rows } = figureLines(result, scene)
const sightlines = result.targets.reduce((n, t) => n + t.visibleByStation.length, 0)
const provenance = {
  commit: gitCommit(),
  node: process.version,
  ranAt: new Date().toISOString(),
  inputSha256: sha256(canonicalInput(input)),
  resultSha256: resultDigest(result),
  terrain: { url: TERRARIUM_TILE_URL, zoom: inputs.range?.zoom ?? null, ...inputs.terrain },
  vegetation: { ...inputs.context.vegetation, url: stats.vriUrl || null, bytes: stats.vriBytes },
}
if (option('archive')) {
  const archive = await retainRun({ input, ...inputs }, retained, result, {
    rowId: 'command-line',
    viewId: scene.viewpoint.id ?? 'viewpoint',
    landformId: findSceneLandform(scene)?.id ?? 'none',
  })
  writeFileSync(option('archive')!, new Uint8Array(await archive.arrayBuffer()))
}
const out = {
  mode: 'run',
  file,
  scene: scene.viewpoint.name ?? null,
  stations: result.stations.length,
  sightlines,
  ms: {
    total: ms,
    terrain: Math.round(stats.terrainMs),
    vegetation: Math.round(stats.vriMs),
    analysis: result.elapsedMs ?? null,
  },
  tiles: { total: stats.tiles, fromCache: stats.cached, missing: stats.missing },
  state: figures.state,
  perspective: figures.perspective,
  planimetric: figures.planimetric,
  diagnostic:
    figures.state === 'ready'
      ? null
      : { perspective: figures.diagnostic.perspective, planimetric: figures.diagnostic.planimetric },
  gaps: figures.gaps.map((g) => g.text),
  rows: rows.map((r) => ({ key: r.key, label: r.label, qualifier: r.qualifier, value: r.value, note: r.note })),
  provenance,
}
if (flag('json')) console.log(JSON.stringify(out, null, 2))
else {
  log(`${out.scene ?? file}: ${out.stations} station(s), ${sightlines.toLocaleString('en-CA')} sightlines`)
  log(
    `  terrain ${stats.tiles} tiles (${stats.cached} cached, ${stats.missing} missing) ${out.ms.terrain} ms; ` +
      `VRI ${(stats.vriBytes / 1e6).toFixed(2)} MB ${out.ms.vegetation} ms; total ${ms} ms`,
  )
  log(`  run ${figures.state}${figures.gaps.length ? `: ${figures.gaps[0].text}` : ''}`)
  for (const row of out.rows)
    log(`  ${row.label} (${row.qualifier ?? ''}): ${row.value}${row.note ? `\n      ${row.note}` : ''}`)
  log(`  input sha256 ${provenance.inputSha256.slice(0, 16)}, result sha256 ${provenance.resultSha256.slice(0, 16)}`)
  if (option('archive')) log(`  wrote ${option('archive')}`)
}
