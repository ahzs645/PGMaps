import type * as bindings from '../pkg/lidar.js'

export interface Plot {
  origin: [number, number, number]
  shape: [number, number, number]
  size: number
  seconds: number
  counts: [number, number, number, number]
  cells: Uint8Array<ArrayBuffer>
  track: Float64Array<ArrayBuffer>
  beams: Float64Array<ArrayBuffer>
  groups: number
  incomplete: number
  returns: number
}
export function run(api: typeof bindings, bytes: Uint8Array | null, size: number, seconds: number): Plot
