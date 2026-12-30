import { readDeepWells, type DeepWells } from './deepWells'
import { PackageError } from './package'

export type DeepWellsAnswer = { wells: DeepWells } | { reason: string }

self.onmessage = async ({ data }: MessageEvent<Blob>) => {
  let answer: DeepWellsAnswer
  try {
    answer = { wells: readDeepWells(new Uint8Array(await data.arrayBuffer())) }
  } catch (error) {
    answer = { reason: error instanceof PackageError ? error.message : 'This file could not be read.' }
  }
  self.postMessage(answer)
}
