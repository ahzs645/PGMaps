// Instantiates `cable_layout.wasm`. Apart from `cableLayout.ts` so the engine's encoding, decoding
// and search steps name no WebAssembly API (the core type check, scripts/core-typecheck): a phone
// build runs the crate natively and hands `CableLayoutEngine` its own instance. In the app it loads
// only in `cableLayout.worker.ts`, behind `cableLayoutClient.ts`.
import { CableLayoutEngine } from './cableLayout'

export async function instantiateCableLayout(source: BufferSource | WebAssembly.Module): Promise<CableLayoutEngine> {
  const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
  return new CableLayoutEngine(await WebAssembly.instantiate(module, {}))
}
