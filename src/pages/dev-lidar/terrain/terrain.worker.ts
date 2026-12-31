/// <reference lib="webworker" />
import { version } from '../../../../node_modules/whitebox-wasm/package.json'
import whiteboxUrl from '../../../../node_modules/whitebox-wasm/whitebox-cli.wasm?url'
import { openGeoTiffModule } from '@/lib/geotiff/geotiffModule'
import { analyzeTerrain, type TerrainOptions, type TerrainResult } from './analysis'

export type TerrainRequest = { file: File; options: TerrainOptions }
export type TerrainReply =
  | { type: 'progress'; stage: string }
  | { type: 'complete'; data: TerrainResult }
  | { type: 'error'; message: string }

const scope = globalThis as unknown as DedicatedWorkerGlobalScope
scope.onmessage = async ({ data: { file, options } }: MessageEvent<TerrainRequest>) => {
  try {
    const started = performance.now()
    const progress = (stage: string) => {
      const elapsed = Math.floor((performance.now() - started) / 1000)
      scope.postMessage({ type: 'progress', stage: elapsed ? elapsed + ' s · ' + stage : stage } satisfies TerrainReply)
    }
    progress('Opening the elevation grid')
    const image = await (await (await openGeoTiffModule()).fromBlob(file)).getImage()
    const data = await analyzeTerrain(
      image,
      { name: file.name, bytes: file.size, whiteboxVersion: version },
      options,
      whiteboxUrl,
      progress,
    )
    scope.postMessage({ type: 'complete', data } satisfies TerrainReply, [
      data.archive.buffer,
      ...data.layers.map((layer) => layer.values.buffer),
    ])
  } catch (error) {
    scope.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : String(error),
    } satisfies TerrainReply)
  }
}
