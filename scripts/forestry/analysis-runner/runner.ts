/**
 * A visibility run off the page, in Node: what `run-analysis.ts` (the command line) and `analysis-server.ts` (the
 * HTTP job wrapper) share. It is the page's own `runAnalysisJob` on the same AWS Terrarium tiles and the same live
 * VRI read, or `replayRun` on a sightline archive, and it reports the Results panel's rows (`runResultMetrics`,
 * through `runFigures`' readiness rule) with provenance. See docs/forestry-visual-quality.md, **Running a run off the
 * page**.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { execSync } from 'node:child_process'
import { decode as decodePng } from 'fast-png'
import { unzipSync } from 'fflate'
import { runAnalysisJob } from '../../../src/pages/dev-forestry/analysisJob.ts'
import { replayRun, retainRun, tileName } from '../../../src/pages/dev-forestry/analysisReplay.ts'
import { parseVegetationStands, vegetationQueryUrl } from '../../../src/pages/dev-forestry/bcVegetationInventory.ts'
import { canonicalInput } from '../../../src/pages/dev-forestry/integrity.ts'
import { parsePreview } from '../../../src/pages/dev-forestry/previewState.ts'
import { openProjectArchive } from '../../../src/pages/dev-forestry/projectArchive.ts'
import { runFigures } from '../../../src/pages/dev-forestry/runFigures.ts'
import { parseScene, type ForestryScene } from '../../../src/pages/dev-forestry/scene.ts'
import { buildSceneInput, findSceneLandform } from '../../../src/pages/dev-forestry/sceneInput.ts'
import type { AnalysisInput, AnalysisResult } from '../../../src/pages/dev-forestry/types.ts'
import { runResultMetrics } from '../../../src/pages/dev-forestry/viewpointSummaryRows.ts'
import {
  DEM_TILE_SIZE,
  ElevationGrid,
  TERRARIUM_TILE_URL,
  decodeTerrariumElevation,
  demTileCoordinates,
  demTileUrl,
  type DemTileRange,
} from '../../../src/lib/forestry/terrain/terrain.ts'

export const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex')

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
export function decodeTerrarium(bytes: Uint8Array): Float32Array {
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

/** What a file holds: a scene to run, or a sightline archive to replay. */
export async function readRunFile(bytes: Uint8Array): Promise<{ scene: ForestryScene } | { archive: Blob }> {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const entries = unzipSync(bytes, { filter: (e) => e.name === 'manifest.json' })
    const manifest = entries['manifest.json'] ? JSON.parse(new TextDecoder().decode(entries['manifest.json'])) : null
    if (manifest?.format === 'pgmaps-sightline-inputs-v1') return { archive: new Blob([bytes as BlobPart]) }
    return { scene: (await openProjectArchive(new Blob([bytes as BlobPart]))).state.scene }
  }
  const raw = JSON.parse(new TextDecoder().decode(bytes)) as { type?: unknown; format?: unknown }
  if (raw?.type === 'pgmaps-driving-preview') {
    const preview = parsePreview(raw)
    if (!preview) throw new Error('The Saved views file could not be read.')
    return { scene: preview.scene }
  }
  if (raw?.format === 'pgmaps-visual-quality-project')
    return { scene: (await openProjectArchive(new Blob([bytes as BlobPart]))).state.scene }
  const scene = parseScene(raw)
  if (!scene) throw new Error('Not a Saved views file, a project, a scene or a sightline archive.')
  return { scene }
}

/** A digest of what the run decided, sample by sample: equal digests are the same run (in one JS engine). */
export function resultDigest(result: AnalysisResult) {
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

/** The run's figures as the page prints them. */
function figureRows(result: AnalysisResult, scene: ForestryScene | null) {
  const figures = runFigures(result)
  const rows = scene
    ? runResultMetrics({ result, block: null, landform: findSceneLandform(scene), thresholds: scene.thresholds })
    : []
  return {
    state: figures.state,
    perspective: figures.perspective,
    planimetric: figures.planimetric,
    diagnostic:
      figures.state === 'ready'
        ? null
        : { perspective: figures.diagnostic.perspective, planimetric: figures.diagnostic.planimetric },
    gaps: figures.gaps.map((g) => g.text),
    rows: rows.map((r) => ({ key: r.key, label: r.label, qualifier: r.qualifier, value: r.value, note: r.note })),
  }
}

/** The key a run is cached under: its canonical input (what `computeAnalysis` reads), or an archive's own bytes. */
export function runKey(read: { scene: ForestryScene } | { archive: Blob }, bytes: Uint8Array): string {
  return 'archive' in read ? `replay-${sha256(bytes)}` : `run-${sha256(canonicalInput(buildSceneInput(read.scene)))}`
}

export type RunOutput = Awaited<ReturnType<typeof runScene>> | Awaited<ReturnType<typeof replayArchive>>

export async function replayArchive(archive: Blob) {
  const started = performance.now()
  const replay = await replayRun(archive)
  return {
    mode: 'replay' as const,
    resultSha256: resultDigest(replay.result),
    matchesRecorded: replay.replayMatches,
    maxDeltaPp: replay.replayMaxDeltaPp,
    mismatches: replay.replayMismatches,
    calcVersion: replay.replayCalcVersion,
    ms: Math.round(performance.now() - started),
    ...figureRows(replay.result, null),
  }
}

/** Runs a scene as the page's worker does, tiles kept under `cacheDir` (null: none kept). */
export async function runScene(scene: ForestryScene, { cacheDir = null as string | null, archive = false } = {}) {
  const stats = { tiles: 0, cached: 0, missing: 0, vriBytes: 0, vriMs: 0, terrainMs: 0, vriUrl: '' }
  const retained = new Map<string, Uint8Array>()
  const loadTerrain = async (range: DemTileRange, onProgress: (done: number, total: number) => void) => {
    const started = performance.now()
    const grid = new ElevationGrid(range)
    const tiles = demTileCoordinates(range)
    let next = 0,
      done = 0,
      missingTileCount = 0
    const lane = async () => {
      while (next < tiles.length) {
        const { x, y } = tiles[next++]
        const path = cacheDir ? join(cacheDir, 'terrarium', String(range.zoom), String(x), `${y}.png`) : null
        try {
          let bytes: Uint8Array
          if (path && existsSync(path)) {
            bytes = new Uint8Array(readFileSync(path))
            stats.cached++
          } else {
            bytes = await fetchBytes(demTileUrl(x, y, range.zoom, TERRARIUM_TILE_URL))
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
    Object.assign(stats, { tiles: tiles.length, missing: missingTileCount, terrainMs: performance.now() - started })
    return { grid, missingTileCount }
  }
  const readVegetation = async (bounds: [number, number, number, number], signal: AbortSignal) => {
    const started = performance.now()
    stats.vriUrl = vegetationQueryUrl(bounds)
    const bytes = await fetchBytes(stats.vriUrl, signal)
    stats.vriBytes = bytes.length
    stats.vriMs = performance.now() - started
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as { exceptions?: unknown }
    if (payload?.exceptions) throw new Error('The BC vegetation inventory refused that query.')
    return parseVegetationStands(payload)
  }
  const started = performance.now()
  const input: AnalysisInput = buildSceneInput(scene)
  const { result, inputs } = await runAnalysisJob(input, { loadTerrain, readVegetation })
  const archiveBytes = archive
    ? new Uint8Array(
        await (
          await retainRun({ input, ...inputs }, retained, result, {
            rowId: 'off-page',
            viewId: scene.viewpoint.id ?? 'viewpoint',
            landformId: findSceneLandform(scene)?.id ?? 'none',
          })
        ).arrayBuffer(),
      )
    : null
  return {
    mode: 'run' as const,
    scene: scene.viewpoint.name ?? null,
    stations: result.stations.length,
    sightlines: result.targets.reduce((n, t) => n + t.visibleByStation.length, 0),
    ms: {
      total: Math.round(performance.now() - started),
      terrain: Math.round(stats.terrainMs),
      vegetation: Math.round(stats.vriMs),
      analysis: result.elapsedMs ?? null,
    },
    tiles: { total: stats.tiles, fromCache: stats.cached, missing: stats.missing },
    ...figureRows(result, scene),
    provenance: {
      commit: gitCommit(),
      node: process.version,
      ranAt: new Date().toISOString(),
      inputSha256: sha256(canonicalInput(input)),
      resultSha256: resultDigest(result),
      terrain: { url: TERRARIUM_TILE_URL, zoom: inputs.range?.zoom ?? null, ...inputs.terrain },
      vegetation: { ...inputs.context.vegetation, url: stats.vriUrl || null, bytes: stats.vriBytes },
    },
    archiveBytes,
  }
}
