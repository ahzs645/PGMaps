/**
 * The TIFF codecs PGMaps writes besides Deflate (fflate) and LERC (`lercEncode.ts`): PackBits
 * (Compression 32773), LZW (5), and the two predictors that go before them (TIFF 6.0 section 14,
 * horizontal differencing, and Technical Note 3's floating-point predictor).
 *
 * Each is written to be read by geotiff.js as well as GDAL: LZW codes are MSB first, start at nine
 * bits and widen one code early, as libtiff writes them and geotiff.js's decoder expects; the table is
 * cleared before code 4094. No DOM and no network.
 */

/** PackBits: literal runs of up to 128 bytes, repeats of 3 to 128 equal bytes. */
export function packBits(input: Uint8Array): Uint8Array {
  const n = input.length
  // Worst case: one header byte for every 128 literal bytes.
  const out = new Uint8Array(n + Math.ceil(n / 128) + 1)
  let o = 0
  let i = 0
  while (i < n) {
    let run = 1
    while (i + run < n && run < 128 && input[i + run] === input[i]) run++
    if (run >= 3) {
      out[o++] = (1 - run) & 0xff
      out[o++] = input[i]
      i += run
      continue
    }
    // A literal run, stopped where a repeat of three or more starts.
    const start = i
    let length = 0
    while (i < n && length < 128) {
      if (i + 2 < n && input[i] === input[i + 1] && input[i] === input[i + 2]) break
      i++
      length++
    }
    out[o++] = length - 1
    out.set(input.subarray(start, start + length), o)
    o += length
  }
  return out.slice(0, o)
}

const CLEAR = 256
const EOI = 257
const FIRST_CODE = 258
/** libtiff clears the table when its next free code would be 4094; geotiff.js holds 4093 entries. */
const CLEAR_AT = 4094

/** One table shared by every call: a generation stamp a key, so clearing it costs nothing. */
let table = new Int32Array(0)
let stamp = new Int32Array(0)
let generation = 0

function freshTable() {
  if (table.length === 0) {
    table = new Int32Array(4096 * 256)
    stamp = new Int32Array(4096 * 256)
  }
  generation++
  if (generation >= 0x7fffffff) {
    stamp.fill(0)
    generation = 1
  }
}

/** LZW as TIFF writes it. */
export function lzw(input: Uint8Array): Uint8Array {
  // At most 12 bits a code and one code a byte, plus clears and the end.
  let out = new Uint8Array(Math.ceil(input.length * 1.6) + 64)
  let o = 0
  let acc = 0
  let accBits = 0
  const emit = (code: number, width: number) => {
    acc = (acc << width) | code
    accBits += width
    while (accBits >= 8) {
      accBits -= 8
      if (o >= out.length) {
        const grown = new Uint8Array(out.length * 2)
        grown.set(out)
        out = grown
      }
      out[o++] = (acc >>> accBits) & 0xff
    }
    acc &= (1 << accBits) - 1
  }
  freshTable()
  let width = 9
  let next = FIRST_CODE
  emit(CLEAR, width)
  if (input.length === 0) {
    emit(EOI, width)
  } else {
    let prefix = input[0]
    for (let i = 1; i < input.length; i++) {
      const c = input[i]
      const key = prefix * 256 + c
      if (stamp[key] === generation) {
        prefix = table[key]
        continue
      }
      emit(prefix, width)
      table[key] = next
      stamp[key] = generation
      next++
      if (next === CLEAR_AT) {
        emit(CLEAR, width)
        freshTable()
        width = 9
        next = FIRST_CODE
      } else if (next >= 1 << width) width++
      prefix = c
    }
    emit(prefix, width)
    next++
    if (next === CLEAR_AT) {
      emit(CLEAR, width)
      width = 9
    } else if (next >= 1 << width) width++
    emit(EOI, width)
  }
  if (accBits > 0) {
    if (o >= out.length) {
      const grown = new Uint8Array(out.length + 1)
      grown.set(out)
      out = grown
    }
    out[o++] = (acc << (8 - accBits)) & 0xff
  }
  return out.slice(0, o)
}

/**
 * Horizontal differencing (Predictor 2) in place, row by row, in the sample's own width and the
 * file's byte order (little-endian). `bytes` holds `rows` rows of `width` samples of `sampleBytes`.
 */
export function differenceRows(bytes: Uint8Array, width: number, rows: number, sampleBytes: 1 | 2 | 4) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let r = 0; r < rows; r++) {
    const base = r * width * sampleBytes
    for (let c = width - 1; c > 0; c--) {
      const at = base + c * sampleBytes
      const before = at - sampleBytes
      if (sampleBytes === 1) bytes[at] = (bytes[at] - bytes[before]) & 0xff
      else if (sampleBytes === 2)
        view.setUint16(at, (view.getUint16(at, true) - view.getUint16(before, true)) & 0xffff, true)
      else view.setUint32(at, (view.getUint32(at, true) - view.getUint32(before, true)) >>> 0, true)
    }
  }
}

/**
 * The floating-point predictor (Predictor 3) in place: each row's samples split into byte planes,
 * most significant first, then each byte differenced from the one before it. `bytes` holds the rows
 * little-endian, as the file stores samples without a predictor.
 */
export function floatPredictRows(bytes: Uint8Array, width: number, rows: number, sampleBytes: 4 | 8) {
  const rowBytes = width * sampleBytes
  const planes = new Uint8Array(rowBytes)
  for (let r = 0; r < rows; r++) {
    const base = r * rowBytes
    for (let c = 0; c < width; c++)
      for (let b = 0; b < sampleBytes; b++)
        // Little-endian byte b of the sample is plane (sampleBytes - 1 - b).
        planes[(sampleBytes - 1 - b) * width + c] = bytes[base + c * sampleBytes + b]
    for (let i = rowBytes - 1; i > 0; i--) planes[i] = (planes[i] - planes[i - 1]) & 0xff
    bytes.set(planes, base)
  }
}
