/**
 * How a scene package crosses to an engine's frame.
 *
 * A package is a few megabytes of structure and tens of megabytes of numbers (three terrain grids of four layers,
 * the stems, the models). Posted as it is, the browser copies every number one by one on this page's main thread
 * and again in the engine's: about a second each for a capture's package. `packScene` puts each long array of
 * numbers into a `Float64Array` (the same doubles, `null` as NaN), whose buffer is handed over, not copied, and
 * the engine turns them back into the arrays it reads (`unpackScene` is that step, kept here for the test and as
 * the reference). Nothing is rounded, so an engine builds exactly the scene it built from the plain package.
 *
 * The same pass gives the package a content key (everything but `createdAt`). An engine that still holds the
 * package with that key is sent the key alone; it answers `pgmaps-engine-scene-needed` when it does not.
 *
 * All of it is work on tens of megabytes: `packSceneSteps` does it a step at a time, for a page that readies a scene
 * while it draws another.
 *
 * An engine says what it takes in its hello (`accepts`); one that names neither is sent the plain package.
 */
import type { ScenePackage } from './scenePackage'
import { finishSteps, inParts, type Steps } from './steps'

/** In an engine's hello `accepts`: long numeric arrays may arrive as `Float64Array`s, NaN for null. */
export const ACCEPTS_PACKED_ARRAYS = 'packed-arrays'
/** In an engine's hello `accepts`: `{ type: 'pgmaps-scene', key }` alone means the package it holds under that key. */
export const ACCEPTS_SCENE_KEYS = 'scene-keys'

/**
 * In an engine's hello `accepts`: a packed array may also arrive narrowed, as `{ $packed, data, nullValue, divisor? }`
 * (`NarrowArray`), every value `data[i] === nullValue ? null : divisor ? data[i] / divisor : data[i]`. PGMaps narrows
 * only where that gives back exactly the doubles it would have sent (`narrowNumbers`), so the engine still builds
 * value for value the plain package: category codes as bytes, centimetre heights as integers.
 */
export const ACCEPTS_NARROW_ARRAYS = 'packed-arrays-v2'

/** A packed array narrowed to the smallest type that gives its doubles back exactly. */
export type NarrowArray = {
  $packed: 'uint8' | 'int16' | 'int32' | 'float32'
  data: Uint8Array | Int16Array | Int32Array | Float32Array
  /** The stored value read as null; NaN for `float32`. */
  nullValue: number
  /** Stored integers are the value times this (10^k): divide to read the value back. */
  divisor?: number
}

/** Arrays shorter than this stay as they are: rings, species lists and the like cost nothing to copy. */
export const PACK_MIN_LENGTH = 1024

export interface PackedScene {
  /** The package with its long numeric arrays as `Float64Array`s. */
  scene: unknown
  /** Their buffers, for the post's transfer list: after the post they are empty here. */
  transfer: ArrayBuffer[]
  /** What the package holds, `createdAt` apart: equal for equal content, whenever it was written. */
  key: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !ArrayBuffer.isView(value)

/** Values read, scaled or hashed in one step: a fraction of a millisecond's work. */
const VALUES_A_STEP = 1 << 16

/** An array of the package to be packed, and the copy of the structure that holds it. */
type LongArray = { values: readonly unknown[] | Float64Array; holder: Record<string, unknown>; name: string }

/** The package's structure copied, its long numeric arrays listed in `long` in the order they stand. */
function outlined(value: unknown, long: LongArray[]): unknown {
  if (Array.isArray(value))
    return value.length && isRecord(value[0]) ? value.map((entry) => outlined(entry, long)) : value
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const [name, entry] of Object.entries(value)) {
    out[name] = outlined(entry, long)
    if (
      entry instanceof Float64Array ||
      (Array.isArray(entry) && entry.length >= PACK_MIN_LENGTH && (entry[0] === null || typeof entry[0] === 'number'))
    )
      long.push({ values: entry, holder: out, name })
  }
  return out
}

/** The array as doubles with NaN for null, or null when it holds anything but finite numbers and nulls. */
function* packedNumbers(values: readonly unknown[]): Steps<Float64Array | null> {
  const out = new Float64Array(values.length)
  let numeric = true
  const read = (from: number, to: number) => {
    for (let i = from; i < to && numeric; i += 1) {
      const value = values[i]
      if (value === null) out[i] = Number.NaN
      else if (typeof value === 'number' && Number.isFinite(value)) out[i] = value
      else numeric = false
    }
  }
  yield* inParts(values.length, VALUES_A_STEP, read)
  return numeric ? out : null
}

const INTEGER_TYPES = [
  { $packed: 'uint8', min: 0, max: 254, nullValue: 255, make: (n: number) => new Uint8Array(n) },
  { $packed: 'int16', min: -32767, max: 32767, nullValue: -32768, make: (n: number) => new Int16Array(n) },
  {
    $packed: 'int32',
    min: -2147483647,
    max: 2147483647,
    nullValue: -2147483648,
    make: (n: number) => new Int32Array(n),
  },
] as const

/**
 * The doubles of a packed array (NaN for null) in the smallest type that gives them back exactly, or null when only
 * doubles do. Integers go as bytes or integers; values that are exactly `k / 10^d` (d up to 4: the package rounds to 2
 * or 3 places, the models' vertices to 4) as the integers `k` with that divisor, which reads back as the same double
 * (`k / 10^d` is correctly rounded on both sides); values a float32 holds exactly as float32. A -0 reads back as 0, as
 * the plain package's JSON writes it.
 */
export function narrowNumbers(values: Float64Array): NarrowArray | null {
  return finishSteps(narrowSteps(values))
}

function* narrowSteps(values: Float64Array): Steps<NarrowArray | null> {
  for (const divisor of DIVISORS) {
    // A quick look first: most arrays rule a divisor out within their first values.
    if (!exactOver(values, divisor, Math.min(values.length, 512))) continue
    const scaled = new Int32Array(values.length)
    let min = Infinity,
      max = -Infinity,
      exact = true
    yield* inParts(values.length, VALUES_A_STEP, (from, to) => {
      for (let i = from; i < to && exact; i += 1) {
        const v = values[i]
        if (Number.isNaN(v)) continue
        const k = Math.round(v * divisor)
        if (k / divisor !== v || k < INT32.min || k > INT32.max) exact = false
        scaled[i] = k
        if (k < min) min = k
        if (k > max) max = k
      }
    })
    if (!exact) continue
    const type = INTEGER_TYPES.find((t) => !(min < t.min) && !(max > t.max)) ?? INT32
    const data = type === INT32 ? scaled : type.make(values.length)
    yield* inParts(values.length, VALUES_A_STEP, (from, to) => {
      for (let i = from; i < to; i += 1) data[i] = Number.isNaN(values[i]) ? type.nullValue : scaled[i]
    })
    return { $packed: type.$packed, data, nullValue: type.nullValue, ...(divisor > 1 ? { divisor } : {}) }
  }
  for (let i = 0; i < values.length; i += 1)
    if (!Number.isNaN(values[i]) && Math.fround(values[i]) !== values[i]) return null
  return { $packed: 'float32', data: Float32Array.from(values), nullValue: Number.NaN }
}

const DIVISORS = [1, 10, 100, 1000, 10000] as const
const INT32 = INTEGER_TYPES[2]

function exactOver(values: Float64Array, divisor: number, count: number): boolean {
  for (let i = 0; i < count; i += 1) {
    const v = values[i]
    if (!Number.isNaN(v) && Math.round(v * divisor) / divisor !== v) return false
  }
  return true
}

const isNarrow = (value: unknown): value is NarrowArray =>
  isRecord(value) && typeof value.$packed === 'string' && ArrayBuffer.isView(value.data)

/** A narrowed array's values, as the plain package holds them. */
export function readNarrow(array: NarrowArray): Array<number | null> {
  const { data, nullValue, divisor } = array
  const plain = new Array<number | null>(data.length)
  for (let i = 0; i < data.length; i += 1) {
    const v = data[i]
    plain[i] = v === nullValue || Number.isNaN(v) ? null : divisor ? v / divisor : v
  }
  return plain
}

/** Two 32-bit hashes of a run of 32-bit words in one pass (murmur3's mixing, two seeds). */
function* hashWords(words: Uint32Array): Steps<[number, number]> {
  let a = 0x9747b28c
  let b = 0x85ebca6b
  yield* inParts(words.length, VALUES_A_STEP, (from, to) => {
    let [x, y] = [a, b]
    for (let i = from; i < to; i += 1) {
      let k = Math.imul(words[i], 0xcc9e2d51)
      k = (k << 15) | (k >>> 17)
      k = Math.imul(k, 0x1b873593)
      x ^= k
      x = (x << 13) | (x >>> 19)
      x = (Math.imul(x, 5) + 0xe6546b64) | 0
      y = Math.imul(y ^ k, 0x27d4eb2f)
      y = (y << 11) | (y >>> 21)
    }
    a = x
    b = y
  })
  const finish = (h: number) => {
    h ^= words.length
    h ^= h >>> 16
    h = Math.imul(h, 0x85ebca6b)
    h ^= h >>> 13
    h = Math.imul(h, 0xc2b2ae35)
    return (h ^ (h >>> 16)) >>> 0
  }
  return [finish(a), finish(b)]
}

/** The hash of a typed array's bytes, padded with zeros to whole 32-bit words. */
function hashBytes(view: ArrayBufferView): Steps<[number, number]> {
  if (view.byteOffset % 4 === 0 && view.byteLength % 4 === 0)
    return hashWords(new Uint32Array(view.buffer, view.byteOffset, view.byteLength / 4))
  const copy = new Uint8Array(Math.ceil(view.byteLength / 4) * 4)
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength))
  return hashWords(new Uint32Array(copy.buffer))
}

const hex = (pair: [number, number]) => pair.map((h) => h.toString(16).padStart(8, '0')).join('')

function* hashText(text: string): Steps<string> {
  const words = new Uint32Array(text.length)
  for (let i = 0; i < text.length; i += 1) words[i] = text.charCodeAt(i)
  return hex(yield* hashWords(words))
}

/** The typed arrays standing in a structure, wherever `JSON.stringify` would come to them. */
function* viewsIn(value: unknown): Generator<ArrayBufferView, void, void> {
  if (ArrayBuffer.isView(value)) yield value
  // Lists of plain values hold none: only the first entry is looked at, as the arrays packed here are of one kind.
  else if (Array.isArray(value)) {
    if (typeof value[0] === 'object') for (const entry of value) yield* viewsIn(entry)
  } else if (isRecord(value)) for (const entry of Object.values(value)) yield* viewsIn(entry)
}

/**
 * The package ready to post: long numeric arrays packed, their buffers listed for transfer, and its content key.
 * The package itself is left as it was.
 */
export function packScene(scene: ScenePackage, options: PackOptions = {}): PackedScene {
  return finishSteps(packSceneSteps(scene, options))
}

export type PackOptions = { narrow?: boolean }

/** `packScene` a step at a time. The scene must not change until the last. */
export function* packSceneSteps(
  scene: ScenePackage,
  { narrow: narrowed = false }: PackOptions = {},
): Steps<PackedScene> {
  const long: LongArray[] = []
  const packed = outlined(scene, long) as Record<string, unknown>
  let transfer: ArrayBuffer[] = []
  for (const { values, holder, name } of long) {
    // A Float64Array here was the package's own before packing: it crosses as it is, or narrowed.
    if (values instanceof Float64Array) continue
    yield
    const numbers = yield* packedNumbers(values)
    if (!numbers) continue
    holder[name] = numbers
    transfer.push(numbers.buffer as ArrayBuffer)
  }
  // The key: the structure as text, each packed array standing in it as its length and hash. Taken before narrowing,
  // so a package has one key however it travels.
  // Any other typed array (a package's own, such as `snowRuns`) by its bytes too: written out as JSON it would be an
  // object of one key a value, megabytes of text to hash.
  const hashes = new Map<ArrayBufferView, string>()
  for (const view of viewsIn(packed)) {
    yield
    hashes.set(view, hex(yield* hashBytes(view)))
  }
  yield
  const outline = JSON.stringify({ ...packed, createdAt: undefined }, (_name, value: unknown) => {
    if (!ArrayBuffer.isView(value)) return value
    const hash = hashes.get(value) ?? hex(finishSteps(hashBytes(value)))
    return value instanceof Float64Array
      ? `f64:${value.length}:${hash}`
      : `${value.constructor.name}:${value.byteLength}:${hash}`
  })
  const key = `${outline.length.toString(16)}-${yield* hashText(outline)}`
  if (!narrowed) return { scene: packed, transfer, key }
  transfer = []
  for (const { holder, name } of long) {
    const numbers = holder[name]
    if (!(numbers instanceof Float64Array)) continue
    yield
    const narrow = yield* narrowSteps(numbers)
    if (narrow) holder[name] = narrow
    transfer.push((narrow?.data ?? numbers).buffer as ArrayBuffer)
  }
  return { scene: packed, transfer: [...new Set(transfer)], key }
}

/**
 * What an engine does with a packed package, in place: every `Float64Array` back to a plain array, NaN to null, and
 * every narrowed array (`packed-arrays-v2`) back through `readNarrow`.
 * The result equals the package that was packed, value for value.
 */
export function unpackScene(value: unknown): unknown {
  if (Array.isArray(value)) {
    if (value.length && isRecord(value[0])) value.forEach(unpackScene)
    return value
  }
  if (!isRecord(value)) return value
  for (const name of Object.keys(value)) {
    const entry = value[name]
    if (isNarrow(entry)) value[name] = readNarrow(entry)
    else if (entry instanceof Float64Array) {
      const plain = new Array<number | null>(entry.length)
      for (let i = 0; i < entry.length; i += 1) {
        const v = entry[i]
        plain[i] = Number.isNaN(v) ? null : v
      }
      value[name] = plain
    } else unpackScene(entry)
  }
  return value
}

/** Whether an engine's hello names a capability. */
export function engineAccepts(accepts: unknown, capability: string): boolean {
  return Array.isArray(accepts) && accepts.includes(capability)
}
