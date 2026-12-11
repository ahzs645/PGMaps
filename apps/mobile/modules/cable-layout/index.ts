import { requireOptionalNativeModule } from 'expo'
import type { CableLayoutNative } from './src/types'

export type { CableLayoutNative } from './src/types'

/**
 * The native module, or `null` in a build made without it (Expo Go, or the libraries not built:
 * `npm run native:cable` at the repository's root, before `expo prebuild`).
 */
export const cableLayoutNative = requireOptionalNativeModule<CableLayoutNative>('PGMapsCableLayout')
