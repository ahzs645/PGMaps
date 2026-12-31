/**
 * The road designer's cable-layout interface (`../../src/pages/dev-forestry-roads/cableLayout/
 * cableLayout.ts`), reached through Metro as `roadDesigner.ts` reaches the field review: the
 * buffer codec and `CableLayoutEngine`, unchanged. The phone gives the engine the native module
 * in place of the browser's WebAssembly (`../cableLayout/nativeEngine.ts`).
 */
export {
  CableLayoutEngine,
  CableLayoutInputError,
  LAYOUT_FORMAT_VERSION,
  decodeCoverResult,
  decodeLayoutResult,
  encodeCoverInput,
  encodeLayoutInput,
  layoutSteps,
  type CableCoverInput,
  type CableLayoutInput,
  type CableLayoutResult,
  type CoverLineResult,
  type LayoutToAnalyse,
} from '@/pages/dev-forestry-roads/cableLayout/cableLayout'
