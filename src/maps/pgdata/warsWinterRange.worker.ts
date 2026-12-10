import { fetchGzipText } from '@/lib/fetchJson'
import {
  computeWinterRangeOverlap,
  processWinterRangeSource,
  type ProcessedWinterRange,
  type WinterRangeSource,
} from './warsWinterRangeCore'
import type { WinterRangeWorkerRequest, WinterRangeWorkerResponse } from './warsWinterRangeProtocol'

export type { WinterRangeWorkerRequest, WinterRangeWorkerResponse } from './warsWinterRangeProtocol'

const workerScope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<WinterRangeWorkerRequest>) => void) | null
  postMessage: (message: WinterRangeWorkerResponse) => void
}

interface LoadedWinterRange {
  decompressedText: string
  processed: ProcessedWinterRange
}

let loadedPromise: Promise<LoadedWinterRange> | null = null
let objectUrl: string | null = null

function isWinterRangeSource(value: unknown): value is WinterRangeSource {
  if (!value || typeof value !== 'object') return false
  const candidate = value as { type?: unknown; features?: unknown }
  return candidate.type === 'FeatureCollection' && Array.isArray(candidate.features)
}

async function fetchWinterRange(url: string): Promise<{ decompressedText: string; source: WinterRangeSource }> {
  let text: string
  try {
    text = await fetchGzipText(url)
  } catch (error) {
    // fetchGzipText rejects the HTML SPA fallback; say why in this map's terms.
    if (error instanceof Error && error.message.includes('file missing')) {
      throw new Error('Dataset is not included in this build')
    }
    throw error
  }
  const parsed = JSON.parse(text) as unknown
  if (!isWinterRangeSource(parsed)) throw new Error('Winter range dataset is not valid GeoJSON')
  return { decompressedText: text, source: parsed }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Winter range worker failed'
}

workerScope.onmessage = (event) => {
  const message = event.data
  if (message.type === 'load') {
    loadedPromise = fetchWinterRange(message.url).then(({ decompressedText, source }) => ({
      decompressedText,
      processed: processWinterRangeSource(source),
    }))
    loadedPromise
      .then(({ decompressedText, processed }) => {
        if (objectUrl) URL.revokeObjectURL(objectUrl)
        objectUrl =
          message.mode === 'blob'
            ? URL.createObjectURL(new Blob([decompressedText], { type: 'application/json' }))
            : null
        workerScope.postMessage({
          type: 'loaded',
          id: message.id,
          data: objectUrl ?? processed.data,
          legend: processed.legend,
          coverage: processed.coverage,
        })
      })
      .catch((error: unknown) => {
        workerScope.postMessage({ type: 'error', id: message.id, stage: 'load', error: errorMessage(error) })
      })
    return
  }

  const currentPromise = loadedPromise
  if (!currentPromise) {
    workerScope.postMessage({
      type: 'error',
      stage: 'overlap',
      id: message.id,
      error: 'Winter range data has not loaded',
    })
    return
  }
  currentPromise
    .then(({ processed }) => {
      const overlap = computeWinterRangeOverlap(message.points, processed.mooseFootprint)
      workerScope.postMessage({ type: 'overlap', id: message.id, overlap })
    })
    .catch((error: unknown) => {
      workerScope.postMessage({
        type: 'error',
        stage: 'overlap',
        id: message.id,
        error: errorMessage(error),
      })
    })
}
