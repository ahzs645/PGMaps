/**
 * A check the app can run on a device: one fixed request to the native cable-layout module and the
 * exact reply the browser's WebAssembly gives it (`test/cableLayoutNative.test.ts` holds this
 * reply to the committed `cable_layout.wasm`). Pass only when every byte matches, through both
 * routes (`call` off the JavaScript thread, and `CableLayoutEngine` over the stepped functions).
 *
 * The request is a final analysis under the catenary model, so the reply runs through the
 * trigonometry and logarithms whose platform versions differed from the WebAssembly's
 * (`crates/cable-layout/src/math.rs`). Its ground is a straight slope, built from exact sums.
 */
import type { CableLayoutNative } from '../../modules/cable-layout/src/types'
import {
  encodeLayoutInput,
  LAYOUT_FORMAT_VERSION,
  type CableLayoutInput,
  type LayoutToAnalyse,
} from '../shared/cableLayout'
import { bytesOf, CABLE_OP, nativeEngine } from './nativeEngine'
import { SELF_CHECK_REPLY } from './selfCheckReply.generated'

const LINE_END_M = 300

export const SELF_CHECK_INPUT: CableLayoutInput = {
  model: 'catenary',
  startKind: 'yarder',
  endKind: 'support',
  towerHeightM: 12,
  cableSystem: 'two-cable',
  trafficableFromStartM: 0,
  trafficableBeforeEndM: 0,
  minClearanceM: 5,
  clearanceFromStartM: 20,
  clearanceBeforeEndM: 20,
  zoneClearanceM: 0,
  loadKN: 20,
  ropeKNPerM: 0.0232,
  runningLinesKNPerM: 0.0073,
  stiffnessKN: 26609.3,
  allowableKN: 141,
  tensionLowKN: 60,
  tensionHighKN: 141,
  tensionStepKN: 1,
  minSupportSpacingM: 10,
  candidateSpacingM: 10,
  minHeightM: 8,
  maxHeightM: 22,
  heightStepM: 2,
  builtSupportAboveM: 22,
  liftOffDeg: 1,
  holdDownDeg: 3,
  maxLoadedDeg: 30,
  maxLoadedEndDeg: 60,
  anchorDistanceM: 20,
  anchorReferenceHeightM: 12,
  minGravityGrade: 0,
  lineEndM: LINE_END_M,
  maxSpans: 1_000_000,
  loadPositions: 32,
  profile: { x0: -20, dx: 1, z: Float64Array.from({ length: LINE_END_M + 41 }, (_, i) => 1000 - 0.5 * (i - 20)) },
  fixedSupports: [],
  noSupportSectors: [],
}

export const SELF_CHECK_LAYOUT: LayoutToAnalyse = {
  preTensionKN: 90,
  complete: true,
  supports: [
    { stationM: 0, heightM: 12 },
    { stationM: 150, heightM: 14 },
    { stationM: LINE_END_M, heightM: 10 },
  ],
}

export interface SelfCheckResult {
  pass: boolean
  /** What failed, in words; empty when it passed. */
  failures: string[]
}

export function fromBase64(text: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const clean = text.replace(/=+$/, '')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let bits = 0
  let value = 0
  let at = 0
  for (const c of clean) {
    value = (value << 6) | alphabet.indexOf(c)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[at++] = (value >> bits) & 0xff
    }
  }
  return out
}

function firstDifference(a: Uint8Array, b: Uint8Array): string | null {
  if (a.length !== b.length) return `${a.length} bytes, expected ${b.length}`
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return `byte ${i} differs (double ${Math.floor(i / 8)})`
  return null
}

/** The fixed request through both routes, compared byte for byte with the WebAssembly's reply. */
export async function cableLayoutSelfCheck(native: CableLayoutNative | null): Promise<SelfCheckResult> {
  const failures: string[] = []
  if (!native) return { pass: false, failures: ['The native cable-layout module is not in this build.'] }
  const expected = fromBase64(SELF_CHECK_REPLY)
  try {
    const format = native.format()
    if (format !== LAYOUT_FORMAT_VERSION) failures.push(`Format ${format}, expected ${LAYOUT_FORMAT_VERSION}.`)
    const called = await native.call(CABLE_OP.analyze, bytesOf(encodeLayoutInput(SELF_CHECK_INPUT, SELF_CHECK_LAYOUT)))
    const callDiff = firstDifference(called, expected)
    if (callDiff) failures.push(`One call: ${callDiff}.`)
    const engine = nativeEngine(native).analyzeRaw(SELF_CHECK_INPUT, SELF_CHECK_LAYOUT)
    const engineDiff = firstDifference(bytesOf(engine), expected)
    if (engineDiff) failures.push(`Engine: ${engineDiff}.`)
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error))
  }
  return { pass: failures.length === 0, failures }
}
