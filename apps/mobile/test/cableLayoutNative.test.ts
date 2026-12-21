// The phone's route to the cable-layout crate (`src/cableLayout/nativeEngine.ts`), checked in Node
// over the browser's own `cable_layout.wasm`: a stand-in for the native module answers through the
// WebAssembly's stepped exports, exactly as the native module answers through the same exports of
// the wasm2c translation of that .wasm (`modules/cable-layout/native`). These tests hold the
// TypeScript between them: the shared `CableLayoutEngine` over `nativeInstance` must give the bytes
// the WebAssembly's own engine gives, and the self-check's stored reply must be the WebAssembly's.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { CableLayoutNative } from '../modules/cable-layout/src/types'
import { instantiateCableLayout } from '@/pages/dev-forestry-roads/cableLayout/cableLayoutWasm'
import {
  CableLayoutInputError,
  encodeLayoutInput,
  layoutSteps,
  type CableLayoutEngine,
  type CableCoverInput,
  type CableLayoutInput,
} from '../src/shared/cableLayout'
import {
  analyzeLayout,
  bytesOf,
  CABLE_OP,
  coverLines,
  doublesOf,
  nativeEngine,
  searchLayout,
} from '../src/cableLayout/nativeEngine'
import { cableLayoutSelfCheck, fromBase64, SELF_CHECK_INPUT, SELF_CHECK_LAYOUT } from '../src/cableLayout/selfCheck'
import { SELF_CHECK_REPLY } from '../src/cableLayout/selfCheckReply.generated'

const wasmBytes = readFileSync(
  new URL('../../../src/pages/dev-forestry-roads/cableLayout/cable_layout.wasm', import.meta.url),
)

interface RawExports {
  memory: WebAssembly.Memory
  cl_alloc(len: number): number
  cl_free(ptr: number, len: number): void
  cl_begin(ptr: number, len: number): number
  cl_step(budget: number): number
  cl_finish(): number
  cl_analyze(ptr: number, len: number): number
  cl_cover(ptr: number, len: number): number
  cl_result_ptr(): number
  cl_result_len(): number
}

/** The native module's interface, answered by the WebAssembly (the same C interface). */
async function wasmNative(): Promise<CableLayoutNative> {
  const instance = await WebAssembly.instantiate(await WebAssembly.compile(wasmBytes), {})
  const x = instance.exports as unknown as RawExports
  const withInput = (bytes: Uint8Array, call: (ptr: number, len: number) => number) => {
    expect(bytes.byteLength % 8).toBe(0)
    const len = bytes.byteLength / 8
    const ptr = x.cl_alloc(len)
    new Uint8Array(x.memory.buffer, ptr, bytes.byteLength).set(bytes)
    try {
      return call(ptr, len)
    } finally {
      x.cl_free(ptr, len)
    }
  }
  const result = () => new Uint8Array(x.memory.buffer, x.cl_result_ptr(), x.cl_result_len() * 8).slice()
  const native: CableLayoutNative = {
    format: () => 2,
    async call(op, input) {
      if (op === CABLE_OP.search) {
        if (native.begin(input) >= 0) while (native.step(4096) < 1);
        if (x.cl_result_len() === 0) native.finish()
      } else if (op === CABLE_OP.analyze) native.analyze(input)
      else if (op === CABLE_OP.cover) native.cover(input)
      else throw new Error(`Unknown cable-layout operation ${op}`)
      // A reply arrives as its own bytes, at an offset that promises no alignment.
      const reply = result()
      const shifted = new Uint8Array(reply.byteLength + 1)
      shifted.set(reply, 1)
      return shifted.subarray(1)
    },
    begin: (input) => withInput(input, x.cl_begin),
    step: (budget) => x.cl_step(budget),
    finish: () => x.cl_finish(),
    analyze: (input) => withInput(input, x.cl_analyze),
    cover: (input) => withInput(input, x.cl_cover),
    result,
  }
  return native
}

const ridge = (x: number) => 1000 - 0.3 * x + 18 * Math.exp(-(((x - 200) / 45) ** 2))
const slope = (x: number) => 1000 - 0.4 * x

function lineOver(terrain: (x: number) => number, lineEndM: number, patch: Partial<CableLayoutInput> = {}) {
  const x0 = -20
  return {
    ...SELF_CHECK_INPUT,
    model: 'parity' as const,
    minClearanceM: 7,
    tensionStepKN: 9,
    heightStepM: 4,
    zoneClearanceM: -1,
    lineEndM,
    profile: { x0, dx: 1, z: Float64Array.from({ length: lineEndM + 41 }, (_, i) => terrain(x0 + i)) },
    ...patch,
  }
}

function coverBatch(): CableCoverInput {
  // The line's own fields beyond the settings are not encoded (`settingsHead`).
  const settings: CableCoverInput['settings'] = lineOver(ridge, 400)
  return {
    settings: { ...settings, model: 'catenary' as const, minHeightM: 12, maxHeightM: 12, tensionStepKN: 4 },
    tailHeightM: 10,
    maxSupports: 2,
    tailStepM: 10,
    minLengthM: 50,
    maxSpansPerLine: 20_000,
    lines: [0, 1, 2].map((k) => ({
      dx: 1,
      z: Float64Array.from({ length: 361 }, (_, i) => ridge(i) - 2 * k),
      maxTailM: 350,
    })),
  }
}

let wasm: CableLayoutEngine
let native: CableLayoutNative
let phone: CableLayoutEngine
beforeAll(async () => {
  wasm = await instantiateCableLayout(wasmBytes)
  native = await wasmNative()
  phone = nativeEngine(native)
})

const same = (a: Float64Array, b: Float64Array) => expect(Buffer.from(bytesOf(a))).toEqual(Buffer.from(bytesOf(b)))

describe('the shared engine over the native module', () => {
  it('searches as the WebAssembly does, step by step', () => {
    for (const input of [lineOver(ridge, 300), lineOver(slope, 200, { model: 'catenary', zoneClearanceM: 0 })]) {
      const steps = (engine: CableLayoutEngine) => {
        const shares: number[] = []
        const run = layoutSteps(engine, input, 64)
        for (let next = run.next(); ; next = run.next()) {
          if (next.done) return { shares, result: next.value }
          shares.push(next.value)
        }
      }
      const a = steps(wasm)
      const b = steps(phone)
      expect(a.shares.length).toBeGreaterThan(1)
      expect(b.shares).toEqual(a.shares)
      expect(b.result).toEqual(a.result)
    }
  })

  it('analyses and screens coverage as the WebAssembly does', () => {
    same(phone.analyzeRaw(SELF_CHECK_INPUT, SELF_CHECK_LAYOUT), wasm.analyzeRaw(SELF_CHECK_INPUT, SELF_CHECK_LAYOUT))
    const cover = coverBatch()
    same(phone.coverRaw(cover), wasm.coverRaw(cover))
  })

  it('refuses input as the WebAssembly does', () => {
    const refused = lineOver(slope, 300, { minClearanceM: 30 })
    expect(() => wasm.begin(refused)).toThrow(CableLayoutInputError)
    expect(() => phone.begin(refused)).toThrow(CableLayoutInputError)
  })
})

describe('one call off the JavaScript thread', () => {
  it('answers with the WebAssembly engine’s results', async () => {
    const input = lineOver(ridge, 300)
    wasm.begin(input)
    const expected = wasm.finish()
    expect(expected.status).toBe('complete')
    expect(await searchLayout(native, input)).toEqual(expected)
    expect(await analyzeLayout(native, SELF_CHECK_INPUT, SELF_CHECK_LAYOUT)).toEqual(
      wasm.analyze(SELF_CHECK_INPUT, SELF_CHECK_LAYOUT),
    )
    expect(await coverLines(native, coverBatch())).toEqual(wasm.cover(coverBatch()))
    await expect(searchLayout(native, lineOver(slope, 300, { minClearanceM: 30 }))).rejects.toThrow(
      CableLayoutInputError,
    )
  })

  it('reads a reply at any offset and refuses a partial double', () => {
    const doubles = Float64Array.of(1.5, -2, Number.NaN)
    const bytes = new Uint8Array(25)
    bytes.set(bytesOf(doubles), 1)
    expect(Array.from(doublesOf(bytes.subarray(1)))).toEqual([1.5, -2, Number.NaN])
    expect(() => doublesOf(bytes.subarray(0, 7))).toThrow()
  })
})

describe('the self-check', () => {
  it('holds the WebAssembly’s reply', () => {
    const reply = wasm.analyzeRaw(SELF_CHECK_INPUT, SELF_CHECK_LAYOUT)
    const text = Buffer.from(bytesOf(reply)).toString('base64')
    if (text !== SELF_CHECK_REPLY) console.log(`selfCheckReply.generated.ts is out of date; the reply is now:\n${text}`)
    expect(SELF_CHECK_REPLY).toBe(text)
    expect(Buffer.from(fromBase64(SELF_CHECK_REPLY))).toEqual(Buffer.from(bytesOf(reply)))
    expect(encodeLayoutInput(SELF_CHECK_INPUT, SELF_CHECK_LAYOUT)[1]).toBe(0) // the catenary model
  })

  it('passes over a module that answers as the WebAssembly does', async () => {
    expect(await cableLayoutSelfCheck(native)).toEqual({ pass: true, failures: [] })
  })

  it('fails on one byte changed, a wrong format or no module', async () => {
    const tampered: CableLayoutNative = {
      ...native,
      async call(op, input) {
        const reply = (await native.call(op, input)).slice()
        reply[100] ^= 1
        return reply
      },
    }
    const t = await cableLayoutSelfCheck(tampered)
    expect(t.pass).toBe(false)
    expect(t.failures).toEqual(['One call: byte 100 differs (double 12).'])
    expect((await cableLayoutSelfCheck({ ...native, format: () => 3 })).failures).toEqual(['Format 3, expected 2.'])
    expect((await cableLayoutSelfCheck(null)).pass).toBe(false)
  })
})

describe('the module’s generated C', () => {
  // `node scripts/generate-cable-wasm2c.mjs --check` regenerates it with wasm2c and compares every
  // byte; this holds the banner to the committed .wasm where wabt is not installed (CI).
  it('was generated from the committed cable_layout.wasm', () => {
    const sha256 = createHash('sha256').update(wasmBytes).digest('hex')
    for (const file of ['cable_layout_wasm.c', 'cable_layout_wasm.h']) {
      const text = readFileSync(new URL(`../modules/cable-layout/native/generated/${file}`, import.meta.url), 'utf8')
      expect(text.slice(0, 400)).toContain(`(sha256 ${sha256})`)
    }
  })
})
