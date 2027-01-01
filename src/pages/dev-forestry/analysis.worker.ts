/**
 * Runs a visibility analysis off the main thread: fetch the DEM tiles the run
 * needs, then walk every sightline. A corridor of a few hundred stations
 * against a few thousand samples is seconds of arithmetic, which would
 * otherwise freeze the map mid-drag. The run itself is `runAnalysisJob`
 * (`analysisJob.ts`), shared with the command-line runner; this worker binds
 * it to the browser's tile cache and inventory reads.
 */

import { loadRetainedTerrain, retainRun, replayRun } from './analysisReplay'
import { runAnalysisJob } from './analysisJob'
import { fetchVegetationStands } from './bcVegetationInventory'
import { loadElevationGrid } from '@/lib/forestry/terrain/demLoader'
import { DEFAULT_REVERSE_SETTINGS, computeReverseViewshed } from './reverseViewshed'
import { MAX_DEM_TILES, demResolutionMeters, demTileRange } from '@/lib/forestry/terrain/terrain'
import { polygonBounds } from './visibility'
import type { AnalysisWorkerRequest, AnalysisWorkerResponse } from './analysisWorkerMessages'

const workerScope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<AnalysisWorkerRequest>) => void) | null
  postMessage: (message: AnalysisWorkerResponse, transfer?: Transferable[]) => void
}

/** DEM tiles are worth keeping between runs: settings change far more often than terrain. */
const post = (message: AnalysisWorkerResponse, transfer?: Transferable[]) => {
  workerScope.postMessage(message, transfer)
}

const vegetationCache = new Map<string, Awaited<ReturnType<typeof fetchVegetationStands>>>()

/** The vegetation read, kept for the last few run areas: settings change far more often than the area. */
function readVegetation(bounds: [number, number, number, number], signal: AbortSignal) {
  const key = JSON.stringify(bounds)
  if (vegetationCache.has(key)) return Promise.resolve(vegetationCache.get(key)!)
  return fetchVegetationStands(bounds, { signal }).then((response) => {
    if (vegetationCache.size >= 3) vegetationCache.delete(vegetationCache.keys().next().value!)
    vegetationCache.set(key, response)
    return response
  })
}

async function runAnalysis(request: Extract<AnalysisWorkerRequest, { type: 'analyze' }>) {
  const { requestId, input } = request
  const retainedTiles = new Map<string, Uint8Array>()
  const { result, inputs } = await runAnalysisJob(
    input,
    {
      loadTerrain: (range, onProgress) =>
        request.retainFor
          ? loadRetainedTerrain(range, retainedTiles, onProgress, loadElevationGrid)
          : loadElevationGrid({ range, onProgress }),
      readVegetation,
      onProgress: (progress) => post({ type: 'progress', requestId, progress }),
    },
    request.inspection,
  )
  const archive = request.retainFor
    ? await retainRun({ input, ...inputs }, retainedTiles, result, request.retainFor)
    : undefined

  // Sample buffers are the bulk of the payload; handing over their memory
  // avoids a structured clone of every grid point.
  const transfer = result.targets.flatMap((target) => [
    target.positions.buffer,
    target.elevations.buffer,
    target.anyVisible.buffer,
    ...(target.anyBareEarthVisible ? [target.anyBareEarthVisible.buffer] : []),
    target.visibleByStation.buffer,
    target.visibleDistances.buffer,
  ]) as Transferable[]

  post({ type: 'result', requestId, result, archive }, transfer)
}

/**
 * The reverse run: fetch terrain over the blocks and every road, then score the
 * roads. Blocks are few and roads are many, so the DEM is the same cost and the
 * sightline count is bounded by the road sampling rather than the grid.
 */
async function runReverse(request: Extract<AnalysisWorkerRequest, { type: 'reverse' }>) {
  const { requestId, input } = request
  if (input.blocks.length === 0) throw new Error('Draw or select a block first')
  if (input.roads.length === 0) throw new Error('No roads in view to test against')

  // Terrain has to cover both ends of every sightline: the blocks and the roads.
  const lngs = input.roads.flatMap((road) => road.coordinates.map(([lng]) => lng))
  const lats = input.roads.flatMap((road) => road.coordinates.map(([, lat]) => lat))
  for (const block of input.blocks) {
    const blockBounds = polygonBounds(block.geometry)
    lngs.push(blockBounds[0], blockBounds[2])
    lats.push(blockBounds[1], blockBounds[3])
  }
  if (lngs.length === 0) throw new Error('Nothing to work from')

  const bounds: [number, number, number, number] = [
    Math.min(...lngs),
    Math.min(...lats),
    Math.max(...lngs),
    Math.max(...lats),
  ]

  const range = demTileRange(bounds, input.settings.demZoom, 600)
  if (range.tileCount > MAX_DEM_TILES) {
    throw new Error(`This view needs ${range.tileCount} terrain tiles. Zoom in, or lower the terrain detail.`)
  }

  post({ type: 'progress', requestId, progress: { phase: 'terrain', completed: 0, total: range.tileCount } })
  const { grid, missingTileCount } = await loadElevationGrid({
    range,
    onProgress: (completed, total) => {
      post({ type: 'progress', requestId, progress: { phase: 'terrain', completed, total } })
    },
  })

  if (missingTileCount > 0)
    throw new Error('Reverse road search has missing terrain. Retry before treating any road as visible or screened.')

  post({ type: 'progress', requestId, progress: { phase: 'sightlines', completed: 0, total: 1 } })
  const result = computeReverseViewshed(
    grid,
    input.blocks.map((block) => block.geometry),
    input.roads,
    {
      ...DEFAULT_REVERSE_SETTINGS,
      observerHeightMeters: input.settings.observerHeightMeters,
      targetOffsetMeters: input.settings.targetOffsetMeters,
      maxViewDistanceMeters: input.settings.maxViewDistanceMeters,
      demResolutionMeters: demResolutionMeters(bounds[1], input.settings.demZoom),
    },
  )

  post({ type: 'reverse-result', requestId, result })
}

workerScope.onmessage = (event: MessageEvent<AnalysisWorkerRequest>) => {
  const request = event.data
  if (request?.type === 'replay') {
    void replayRun(request.archive)
      .then((replay) => post({ type: 'result', requestId: request.requestId, ...replay }))
      .catch((e) => post({ type: 'error', requestId: request.requestId, message: String(e) }))
    return
  }
  if (request?.type === 'reverse') {
    runReverse(request).catch((error: unknown) => {
      post({
        type: 'error',
        requestId: request.requestId,
        message: error instanceof Error ? error.message : String(error),
      })
    })
    return
  }
  if (request?.type !== 'analyze') return
  runAnalysis(request).catch((error: unknown) => {
    post({
      type: 'error',
      requestId: request.requestId,
      message: error instanceof Error ? error.message : String(error),
    })
  })
}
