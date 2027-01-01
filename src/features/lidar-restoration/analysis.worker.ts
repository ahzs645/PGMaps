/// <reference lib="webworker" />
import { createLazPerf } from 'laz-perf'
import batchUrl from '@/lib/lidar/laz_batch.wasm?url'
import { pointDecoderFactory } from '@/lib/lidar/lazBatch'
import wasmUrl from 'laz-perf/lib/web/laz-perf.wasm?url'
import { runRestoration } from './run'
import type { AnalysisOptions } from './model'

const scope = globalThis as unknown as DedicatedWorkerGlobalScope
scope.onmessage = async ({ data }: MessageEvent<{ files: File[]; options: AnalysisOptions }>) => {
  try {
    const result = await runRestoration(
      data.files,
      data.options,
      pointDecoderFactory(() => createLazPerf({ locateFile: () => wasmUrl }), batchUrl),
      (progress) => scope.postMessage({ type: 'progress', progress }),
    )
    scope.postMessage(
      { type: 'done', result },
      Object.values(result.rasters).map((r) => r.values.buffer),
    )
  } catch (error) {
    scope.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
