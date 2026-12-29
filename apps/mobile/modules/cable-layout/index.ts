import { requireOptionalNativeModule } from 'expo'
import type { CableLayoutNative } from './src/types'

export type { CableLayoutNative } from './src/types'

/**
 * The native module (the browser's `cable_layout.wasm` translated to C by wasm2c, `native/`), or
 * `null` in a build made without it (Expo Go, or a build that excludes it from autolinking).
 */
export const cableLayoutNative = requireOptionalNativeModule<CableLayoutNative>('PGMapsCableLayout')
