/**
 * The cable-layout crate built natively answers exactly as the browser's WebAssembly does.
 *
 *   npm run native:cable-parity              build the host library, record, replay, compare
 *   npm run native:cable-parity -- --count N generated requests (default 300)
 *
 * Every request is encoded once (`cableLayout.ts`'s encoders, or the buffer the tests sent) and
 * answered three times: by the committed `cable_layout.wasm` in Node, driven step by step as
 * `CableLayoutEngine` drives it; by the host's static library through `cl_native_call`, the call the
 * phone module makes; and by the same library's stepped interface. The replies are compared value
 * by value on their bits (NaN included): any difference fails the check and is listed, never
 * forgiven by a tolerance. Requests come from three places:
 *
 * 1. the crate's own tests (`crates/cable-layout/tests`), their fixtures written out here;
 * 2. the TypeScript tests (`vitest.record.config.mts` records what they send the engine);
 * 3. generated: searches, analyses of found and altered layouts, and coverage batches over random
 *    ground, from a fixed seed.
 */
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  decodeLayoutResult,
  encodeCoverInput,
  encodeLayoutInput,
  type CableCoverInput,
  type CableLayoutInput,
  type LayoutToAnalyse,
} from '../../src/pages/dev-forestry-roads/cableLayout/cableLayout'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const crate = join(root, 'crates', 'cable-layout')
const work = join(crate, 'target', 'parity')
const wasmFile = join(root, 'src', 'pages', 'dev-forestry-roads', 'cableLayout', 'cable_layout.wasm')

const SEARCH = 1
const ANALYZE = 2
const COVER = 3
const OPS = { [SEARCH]: 'search', [ANALYZE]: 'analyze', [COVER]: 'cover' } as const

interface Request {
  op: typeof SEARCH | typeof ANALYZE | typeof COVER
  /** Spans per `cl_step` in the stepped runs, as the browser's cooperative slices vary it. */
  budget: number
  data: Float64Array
  source: string
}

const argCount = process.argv.indexOf('--count')
const generatedCount = argCount > 0 ? Number(process.argv[argCount + 1]) : 300

// --- A seeded generator --------------------------------------------------------------------------

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const random = mulberry32(20261210)
const between = (lo: number, hi: number) => lo + (hi - lo) * random()
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]
const BUDGETS = [1, 7, 97, 500, 1000, 4096]

// --- 1. The crate's own fixtures (tests/common/mod.rs, parity_vectors.rs, coverage.rs) -----------

const slope = (x: number) => 1000 - 0.4 * x
const valley = (x: number) => 1000 - 0.6 * x + 0.0006 * x * x
const ridge = (x: number) => 1000 - 0.3 * x + 18 * Math.exp(-(((x - 200) / 45) ** 2))

type Settings = Omit<CableLayoutInput, 'profile' | 'fixedSupports' | 'noSupportSectors' | 'lineEndM'>

/** SEILAPLAN's Standard set with a 20 kN load (`standard` in tests/common/mod.rs). */
function standardSettings(model: 'parity' | 'catenary'): Settings {
  return {
    model,
    startKind: 'yarder',
    endKind: 'support',
    towerHeightM: 12,
    cableSystem: 'two-cable',
    trafficableFromStartM: 0,
    trafficableBeforeEndM: 0,
    minClearanceM: 7,
    clearanceFromStartM: 20,
    clearanceBeforeEndM: 20,
    zoneClearanceM: model === 'parity' ? -1 : 0,
    loadKN: 20,
    ropeKNPerM: 0.0232,
    runningLinesKNPerM: 0.0073,
    stiffnessKN: 100 * 266.093,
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
    maxSpans: 5_000_000,
    loadPositions: 32,
  }
}

function standard(
  model: 'parity' | 'catenary',
  ground: (x: number) => number,
  lineEndM: number,
  patch: Partial<CableLayoutInput> = {},
): CableLayoutInput {
  const x0 = -20
  return {
    ...standardSettings(model),
    lineEndM,
    profile: { x0, dx: 1, z: Float64Array.from({ length: lineEndM + 41 }, (_, i) => ground(x0 + i)) },
    fixedSupports: [],
    noSupportSectors: [],
    ...patch,
  }
}

const layout = (preTensionKN: number, complete: boolean, points: [number, number][]): LayoutToAnalyse => ({
  preTensionKN,
  complete,
  supports: points.map(([stationM, heightM]) => ({ stationM, heightM })),
})

/** Sylvaccess 3.6's trailer preset (`trailer` in tests/coverage.rs). */
function trailer(maxSupports: number): Omit<CableCoverInput, 'lines'> {
  const G = 9.80665
  const allowable = (35_000 * G) / 1000 / 2.5
  return {
    settings: {
      ...standardSettings('catenary'),
      towerHeightM: 10.5,
      cableSystem: 'multi-cable',
      minClearanceM: 3.5,
      clearanceFromStartM: 10,
      clearanceBeforeEndM: 10,
      zoneClearanceM: 0,
      loadKN: (2_900 * G) / 1000,
      ropeKNPerM: (1.85 * G) / 1000,
      runningLinesKNPerM: (1 * G) / 1000,
      stiffnessKN: 100 * Math.PI * 81,
      allowableKN: allowable,
      tensionLowKN: allowable / 32,
      tensionHighKN: allowable,
      tensionStepKN: allowable / 32,
      minSupportSpacingM: 50,
      candidateSpacingM: 5,
      minHeightM: 12,
      maxHeightM: 12,
      heightStepM: 1,
      builtSupportAboveM: 100,
      liftOffDeg: 0,
      holdDownDeg: 0,
      maxLoadedDeg: 30,
      maxLoadedEndDeg: 90,
      anchorDistanceM: 17,
      anchorReferenceHeightM: 12,
      minGravityGrade: 0,
      maxSpans: 1_000_000,
      loadPositions: 32,
    },
    tailHeightM: 12,
    maxSupports,
    tailStepM: 5,
    minLengthM: 100,
    maxSpansPerLine: 20_000,
  }
}

function concaveLine(bearingDeg: number) {
  const ground = (y: number) => (y >= 400 ? 500 + 0.0015 * (y - 400) ** 2 : 500 + 0.05 * (400 - y))
  // The ground varies with northing only, so the bearing's cosine is all the line needs.
  const c = Math.cos((bearingDeg * Math.PI) / 180)
  const dx = 2.5
  const z = Float64Array.from({ length: Math.floor(320 / dx) + 1 }, (_, i) => ground(402.5 + c * i * dx))
  const usable = 300 - Math.SQRT2 * 17
  let tail = 0
  for (let i = 0; i < z.length; i++) {
    const x = i * dx
    if (Math.hypot(x, z[i] - z[0]) > usable) break
    tail = x
  }
  return { dx, z, maxTailM: tail }
}

function crateRequests(): Request[] {
  const out: Request[] = []
  const search = (input: CableLayoutInput, name: string) =>
    out.push({ op: SEARCH, budget: 1000, data: encodeLayoutInput(input), source: `crate: ${name}` })
  const analyze = (input: CableLayoutInput, l: LayoutToAnalyse, name: string) =>
    out.push({ op: ANALYZE, budget: 0, data: encodeLayoutInput(input, l), source: `crate: ${name}` })
  search(standard('parity', slope, 250), 'vector A')
  search(standard('parity', valley, 400), 'vector B')
  search(standard('parity', ridge, 400), 'vector C')
  search(standard('parity', ridge, 400, { fixedSupports: [{ stationM: 150, heightM: 14 }] }), 'vector D')
  search(
    standard('parity', ridge, 400, { endKind: 'anchor', noSupportSectors: [{ fromM: 170, toM: 230 }] }),
    'vector E',
  )
  search(standard('parity', valley, 400, { startKind: 'support' }), 'vector F')
  search(standard('parity', ridge, 400, { loadKN: 35 }), 'vector G')
  for (const [name, g] of [
    ['slope', slope],
    ['valley', valley],
    ['ridge', ridge],
  ] as const)
    search(standard('catenary', g, 400), `catenary ${name}`)
  search(standard('catenary', ridge, 400, { noSupportSectors: [{ fromM: 150, toM: 250 }] }), 'catenary sector')
  const gap = standard('catenary', ridge, 400)
  const z = Float64Array.from(gap.profile.z)
  z.fill(NaN, 180, 190)
  search({ ...gap, profile: { ...gap.profile, z } }, 'catenary unknown ground')
  analyze(
    standard('parity', slope, 250),
    layout(83, true, [
      [0, 12],
      [210, 22],
      [250, 0],
    ]),
    'final analysis A',
  )
  analyze(
    standard('parity', valley, 400),
    layout(66, true, [
      [0, 12],
      [400, 6],
    ]),
    'final analysis B',
  )
  analyze(
    standard('parity', ridge, 400),
    layout(83, true, [
      [0, 12],
      [200, 10],
      [400, 10],
    ]),
    'final analysis C',
  )
  analyze(
    standard('parity', ridge, 400),
    layout(106, false, [
      [0, 12],
      [150, 14],
    ]),
    'final analysis D',
  )
  analyze(
    standard('parity', ridge, 400, { endKind: 'anchor' }),
    layout(66, true, [
      [0, 12],
      [200, 10],
      [380, 10],
      [400, 0],
    ]),
    'final analysis E',
  )
  analyze(
    standard('parity', valley, 400, { startKind: 'support' }),
    layout(61, true, [
      [0, 22],
      [400, 6],
    ]),
    'final analysis F',
  )
  for (const [bearing, supports] of [
    [0, 3],
    [90, 3],
    [90, 0],
    [180, 3],
  ] as const)
    out.push({
      op: COVER,
      budget: 0,
      data: encodeCoverInput({ ...trailer(supports), lines: [concaveLine(bearing)] }),
      source: `crate: coverage bearing ${bearing}, ${supports} supports`,
    })
  const floor = concaveLine(90)
  const holed = Float64Array.from(floor.z)
  holed.fill(NaN, 60, 64)
  out.push({
    op: COVER,
    budget: 0,
    data: encodeCoverInput({ ...trailer(3), lines: [{ dx: floor.dx, z: holed, maxTailM: 250 }] }),
    source: 'crate: coverage across unknown ground',
  })
  const everyBearing = Array.from({ length: 180 }, (_, i) => concaveLine(i * 2))
  out.push({
    op: COVER,
    budget: 0,
    data: encodeCoverInput({ ...trailer(3), lines: everyBearing }),
    source: 'crate: coverage every second bearing',
  })
  // The crate's refusals: an empty buffer, a wrong version, a two-cable line uphill.
  out.push({ op: SEARCH, budget: 1, data: new Float64Array(0), source: 'crate: empty input' })
  out.push({ op: SEARCH, budget: 1, data: Float64Array.of(9, 0, 0), source: 'crate: unknown version' })
  out.push({
    op: SEARCH,
    budget: 1,
    data: encodeLayoutInput(standard('parity', (x) => 900 + 0.3 * x, 400)),
    source: 'crate: two-cable uphill',
  })
  return out
}

// --- 2. The TypeScript tests' requests ------------------------------------------------------------

function recordedRequests(): Request[] {
  const dir = join(work, 'recorded')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  execFileSync('npx', ['vitest', 'run', '--config', 'scripts/cable-native/vitest.record.config.mts'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, CABLE_PARITY_RECORD: dir },
  })
  const out: Request[] = []
  for (const file of readdirSync(dir).sort())
    for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
      if (!line) continue
      const { op, source, data } = JSON.parse(line) as { op: Request['op']; source: string; data: string }
      const bytes = Buffer.from(data, 'base64')
      out.push({
        op,
        budget: pick(BUDGETS),
        data: new Float64Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 8).slice(),
        source: `test: ${source.slice(root.length + 1)}`,
      })
    }
  return out
}

// --- 3. Generated requests ------------------------------------------------------------------------

/** Rolling ground with a ridge or a hollow, sometimes a gap of unknown ground. */
function randomGround(length: number, dx: number, x0: number) {
  const base = between(400, 1400)
  const grade = between(-0.55, 0.55)
  const waves = Array.from({ length: 3 }, () => ({
    a: between(0, 12),
    k: between(0.005, 0.06),
    p: between(0, 2 * Math.PI),
  }))
  const bump = { at: between(0, length), w: between(15, 80), h: between(-25, 25) }
  const n = Math.floor((length - x0) / dx) + 1
  const z = Float64Array.from({ length: n }, (_, i) => {
    const x = x0 + i * dx
    let v = base + grade * x + bump.h * Math.exp(-(((x - bump.at) / bump.w) ** 2))
    for (const w of waves) v += w.a * Math.sin(w.k * x + w.p)
    return v
  })
  if (random() < 0.15) {
    const at = Math.floor(between(0.2, 0.8) * n)
    z.fill(NaN, at, Math.min(n, at + Math.floor(between(1, 12))))
  }
  return z
}

function randomSettings(): Settings {
  const model = random() < 0.5 ? 'parity' : 'catenary'
  const allowable = between(90, 220)
  const minHeight = pick([6, 8, 10])
  return {
    ...standardSettings(model),
    startKind: pick(['yarder', 'yarder', 'support', 'anchor'] as const),
    endKind: pick(['support', 'anchor'] as const),
    towerHeightM: between(8, 16),
    cableSystem: random() < 0.6 ? 'multi-cable' : 'two-cable',
    // Below the lowest support, and end zones longer than 0 m (an anchor end needs one).
    minClearanceM: between(3, minHeight - 1),
    clearanceFromStartM: between(5, 30),
    clearanceBeforeEndM: between(5, 30),
    loadKN: between(10, 40),
    ropeKNPerM: between(0.015, 0.035),
    runningLinesKNPerM: between(0.004, 0.012),
    stiffnessKN: between(15_000, 35_000),
    allowableKN: allowable,
    tensionLowKN: allowable * between(0.3, 0.5),
    tensionHighKN: allowable,
    tensionStepKN: allowable / pick([16, 24, 32]),
    minSupportSpacingM: pick([10, 15, 20]),
    candidateSpacingM: pick([10, 15, 20, 25]),
    minHeightM: minHeight,
    maxHeightM: minHeight + pick([6, 8, 12]),
    heightStepM: pick([2, 3, 4]),
    builtSupportAboveM: pick([14, 18, 22]),
    liftOffDeg: between(0, 2),
    holdDownDeg: between(0, 4),
    maxLoadedDeg: between(20, 40),
    maxLoadedEndDeg: between(45, 80),
    anchorDistanceM: between(10, 30),
    minGravityGrade: random() < 0.2 ? between(0.01, 0.08) : 0,
    maxSpans: 400_000,
    loadPositions: pick([8, 16, 32]),
  }
}

function randomSearch(): CableLayoutInput {
  const lineEndM = Math.round(between(80, 320))
  const dx = pick([1, 2, 2.5])
  const x0 = -pick([0, 10, 20])
  const settings = randomSettings()
  const z = randomGround(lineEndM + 20, dx, x0)
  // A two-cable (gravity) system needs the yarder above the end; the crate refuses it otherwise.
  const end = z[Math.round((lineEndM - x0) / dx)]
  if (!(end < z[Math.round(-x0 / dx)])) settings.cableSystem = 'multi-cable'
  // A fixed support outside the no-support sector, which the crate refuses inside one.
  const fixedSupports =
    random() < 0.2
      ? [{ stationM: Math.round(between(0.1, 0.18) * lineEndM), heightM: random() < 0.5 ? undefined : 12 }]
      : []
  const noSupportSectors =
    random() < 0.25
      ? [{ fromM: Math.round(between(0.2, 0.5) * lineEndM), toM: Math.round(between(0.55, 0.8) * lineEndM) }]
      : []
  return {
    ...settings,
    lineEndM,
    profile: { x0, dx, z },
    fixedSupports,
    noSupportSectors,
  }
}

function randomCover(): CableCoverInput {
  const settings = randomSettings()
  const height = pick([10, 12, 14])
  return {
    settings: {
      ...settings,
      model: 'catenary',
      startKind: 'yarder',
      minHeightM: height,
      maxHeightM: height,
      tensionStepKN: settings.allowableKN / 32,
    },
    tailHeightM: pick([8, 10, 12]),
    maxSupports: Math.floor(between(0, 4)),
    tailStepM: pick([5, 10]),
    minLengthM: pick([50, 100]),
    maxSpansPerLine: pick([2_000, 20_000]),
    lines: Array.from({ length: Math.floor(between(1, 6)) }, () => {
      const dx = pick([2, 2.5, 5])
      const length = between(150, 350)
      return { dx, z: randomGround(length, dx, 0), maxTailM: length * between(0.6, 0.95) }
    }),
  }
}

// --- The two builds -------------------------------------------------------------------------------

interface Wasm {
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

/** The stepped calls `CableLayoutEngine` makes, and `replay.c` mirrors. */
function wasmReply(x: Wasm, r: Request): Float64Array {
  const ptr = x.cl_alloc(r.data.length)
  new Float64Array(x.memory.buffer, ptr, r.data.length).set(r.data)
  try {
    if (r.op === SEARCH) {
      if (x.cl_begin(ptr, r.data.length) >= 0) while (x.cl_step(r.budget) < 1);
      if (x.cl_result_len() === 0) x.cl_finish()
    } else if (r.op === ANALYZE) x.cl_analyze(ptr, r.data.length)
    else x.cl_cover(ptr, r.data.length)
  } finally {
    x.cl_free(ptr, r.data.length)
  }
  return new Float64Array(x.memory.buffer, x.cl_result_ptr(), x.cl_result_len()).slice()
}

function buildNative(): string {
  execFileSync(process.execPath, [join(root, 'scripts', 'build-cable-native.mjs'), '--host'], { stdio: 'inherit' })
  const host = /^host: (.+)$/m.exec(execFileSync('rustc', ['-vV'], { cwd: crate, encoding: 'utf8' }))![1].trim()
  const lib = join(crate, 'target', host, 'release', 'libcable_layout.a')
  const exe = join(work, 'replay')
  execFileSync(
    'cc',
    ['-O2', '-I', join(crate, 'include'), join(root, 'scripts', 'cable-native', 'replay.c'), lib, '-o', exe],
    {
      stdio: 'inherit',
    },
  )
  return exe
}

function nativeReplies(exe: string, requests: Request[]): [Float64Array, Float64Array][] {
  const parts: Buffer[] = []
  for (const r of requests) {
    const head = Buffer.alloc(12)
    head.writeUInt32LE(r.op, 0)
    head.writeUInt32LE(r.budget, 4)
    head.writeUInt32LE(r.data.length, 8)
    parts.push(head, Buffer.from(r.data.buffer, r.data.byteOffset, r.data.byteLength))
  }
  const inFile = join(work, 'requests.bin')
  const outFile = join(work, 'replies.bin')
  writeFileSync(inFile, Buffer.concat(parts))
  execFileSync(exe, [inFile, outFile], { stdio: 'inherit' })
  const bytes = readFileSync(outFile)
  let at = 0
  const next = () => {
    const n = bytes.readUInt32LE(at)
    at += 4
    const v = new Float64Array(n)
    for (let i = 0; i < n; i++) v[i] = bytes.readDoubleLE(at + 8 * i)
    at += 8 * n
    return v
  }
  return requests.map(() => [next(), next()])
}

/** The first value whose bits differ, or -1. */
function firstDifference(a: Float64Array, b: Float64Array): number {
  const n = Math.max(a.length, b.length)
  const ab = new BigUint64Array(a.buffer, a.byteOffset, a.length)
  const bb = new BigUint64Array(b.buffer, b.byteOffset, b.length)
  for (let i = 0; i < n; i++) {
    if (i >= a.length || i >= b.length) return i
    // Every NaN the crate writes is the same NaN; compare bits so a changed payload shows too.
    if (ab[i] !== bb[i]) return i
  }
  return -1
}

/** The vendored libm is the toolchain's own (`libm/PROVENANCE.md`), when its source is installed. */
function checkLibm() {
  const sysroot = execFileSync('rustc', ['--print', 'sysroot'], { cwd: crate, encoding: 'utf8' }).trim()
  const upstream = join(sysroot, 'lib', 'rustlib', 'src', 'rust', 'library', 'compiler-builtins', 'libm')
  if (!existsSync(upstream)) {
    process.stdout.write('rust-src is not installed: the vendored libm was not compared with the toolchain.\n')
    return
  }
  for (const part of ['src', 'build.rs', 'configure.rs', 'Cargo.toml', 'LICENSE.txt', 'README.md'])
    execFileSync('diff', ['-r', join(upstream, part), join(crate, 'libm', part)], { stdio: 'inherit' })
  process.stdout.write("The vendored libm is the toolchain's own.\n")
}

async function main() {
  checkLibm()
  mkdirSync(work, { recursive: true })
  const exe = buildNative()
  const { instance } = await WebAssembly.instantiate(readFileSync(wasmFile), {})
  const wasm = instance.exports as unknown as Wasm

  const requests = [...crateRequests(), ...recordedRequests()]
  const fromTests = requests.length
  // Generated: searches, then analyses of what they found (as found, at another tension, with a
  // support moved), then coverage batches.
  const searches = Math.round(generatedCount * 0.4)
  const covers = Math.round(generatedCount * 0.25)
  const generated: Request[] = []
  const found: { input: CableLayoutInput; reply: Float64Array }[] = []
  for (let i = 0; i < searches; i++) {
    const input = randomSearch()
    const r: Request = {
      op: SEARCH,
      budget: pick(BUDGETS),
      data: encodeLayoutInput(input),
      source: `generated search ${i}`,
    }
    generated.push(r)
    found.push({ input, reply: wasmReply(wasm, r) })
  }
  let analyses = 0
  for (let i = 0; analyses < generatedCount - searches - covers && i < 50 * generatedCount; i++) {
    const { input, reply } = found[i % found.length]
    if (reply[1] === 1) continue
    const result = decodeLayoutResult(reply)
    const supports = result.supports.filter((s) => s.kind !== 'anchor')
    if (supports.length < 2 || result.preTensionKN === null) continue
    const points = supports.map((s) => ({ stationM: s.stationM, heightM: s.heightM }))
    const variant = analyses % 3
    if (variant === 1 && points.length > 2) {
      const k = 1 + Math.floor(random() * (points.length - 2))
      points[k] = { ...points[k], heightM: points[k].heightM + pick([-2, 2, 4]) }
    }
    const tension = variant === 2 ? result.preTensionKN * between(0.8, 1.2) : result.preTensionKN
    generated.push({
      op: ANALYZE,
      budget: 0,
      data: encodeLayoutInput(input, {
        preTensionKN: tension,
        complete: result.status === 'complete',
        supports: points,
      }),
      source: `generated analysis ${analyses} (${['as found', 'support raised or lowered', 'other tension'][variant]})`,
    })
    analyses++
  }
  for (let i = 0; i < covers; i++)
    generated.push({ op: COVER, budget: 0, data: encodeCoverInput(randomCover()), source: `generated coverage ${i}` })
  requests.push(...generated)

  const native = nativeReplies(exe, requests)
  const counts = { search: 0, analyze: 0, cover: 0 }
  const refused = { search: 0, analyze: 0, cover: 0 }
  const differences: string[] = []
  const reasons = new Map<string, number>()
  requests.forEach((r, i) => {
    const kind = OPS[r.op]
    counts[kind]++
    const w = wasmReply(wasm, r)
    if (w[1] === 1) {
      refused[kind]++
      reasons.set(`${kind} ${w[2]}`, (reasons.get(`${kind} ${w[2]}`) ?? 0) + 1)
    }
    const [once, stepped] = native[i]
    for (const [name, reply] of [
      ['cl_native_call', once],
      ['native stepped', stepped],
    ] as const) {
      const at = firstDifference(w, reply)
      if (at >= 0)
        differences.push(
          `${r.source} (${kind}): WebAssembly and ${name} differ at value ${at} of ${w.length}/${reply.length}: ${w[at]} vs ${reply[at]}`,
        )
    }
  })

  const total = requests.length
  process.stdout.write(
    `Requests: ${total} (${fromTests} from the crate's and the TypeScript tests, ${generated.length} generated): ` +
      `${counts.search} searches, ${counts.analyze} analyses, ${counts.cover} coverage batches; ` +
      `${refused.search + refused.analyze + refused.cover} of them refused input (${[...reasons].map(([k, n]) => `${k}: ${n}`).join(', ')}).\n`,
  )
  if (differences.length) {
    process.stderr.write(`${differences.length} replies differ:\n${differences.join('\n')}\n`)
    process.exit(1)
  }
  process.stdout.write(
    'Every reply is the same, bit for bit: WebAssembly, cl_native_call and the native stepped interface.\n',
  )
}

await main()
