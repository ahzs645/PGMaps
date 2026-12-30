import type { StorageOptions, StorageRun } from './storage'
import { runStorage } from './storage'
import type { Network } from './network'
import { drawTransport, repeatStorage, type Draw, type StorageCase } from './trials'
import { runTransport, type Release, type TransportOptions, type TransportRun } from './transport'
import { normalFlow } from './water'
import type { Outcome } from './zones'

export type TransportRequest = {
  kind: 'transport'
  network: Network
  discharges: number[]
  roughness: number
  release: Release
  options: TransportOptions
}
export type StorageRequest = { kind: 'storage'; options: StorageOptions }
export type DrawsRequest = {
  kind: 'draws'
  network: Network
  discharge: number
  roughness: number
  release: Release
  options: TransportOptions
  draws: number
  spread: number
}
export type RepeatsRequest = {
  kind: 'repeats'
  options: StorageOptions
  /** Each is run under every seed, over the same `options`. */
  cases: StorageCase[]
  seeds: number
  first: number
  second: number
}
export type RunRequest = TransportRequest | StorageRequest | DrawsRequest | RepeatsRequest

export interface RunResults {
  transport: TransportRun[]
  storage: StorageRun
  draws: Draw[]
  /** By case, then seed. */
  repeats: Outcome[][]
}
export type RunReply = { result: RunResults[RunRequest['kind']] } | { error: string }

const buffersOf = (run: object) =>
  Object.values(run).flatMap((value: unknown) => (ArrayBuffer.isView(value) ? [value.buffer as ArrayBuffer] : []))

self.onmessage = ({ data }: MessageEvent<RunRequest>) => {
  try {
    if (data.kind === 'transport') {
      const { network, discharges, roughness, release, options } = data
      const result = discharges.map((discharge) =>
        runTransport(network, normalFlow(network, discharge, roughness), release, options),
      )
      self.postMessage({ result }, { transfer: result.flatMap(buffersOf) })
    } else if (data.kind === 'storage') {
      const result = runStorage(data.options)
      self.postMessage({ result }, { transfer: buffersOf(result) })
    } else if (data.kind === 'draws') {
      const { network, discharge, roughness, release, options, draws, spread } = data
      self.postMessage({ result: drawTransport(network, discharge, roughness, release, options, { draws, spread }) })
    } else {
      const { options, cases, seeds, first, second } = data
      const result = repeatStorage(options, cases, seeds, first, second)
      self.postMessage({ result }, { transfer: result.flat().flatMap(buffersOf) })
    }
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The run stopped.' } satisfies RunReply)
  }
}
